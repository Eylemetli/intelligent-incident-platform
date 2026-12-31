import { Inject, Injectable } from '@nestjs/common';
import { DataSource, In, Not } from 'typeorm';
import { remediationConfig, type RemediationConfig } from '../config/remediation.config';
import { Incident } from './entities/incident.entity';
import {
    RemediationAction,
    RemediationAttempt,
    RemediationStatus,
} from './entities/remediation-attempt.entity';
import { RemediationPolicyService } from './remediation-policy.service';
import type {
    AuthorizeRemediationInput,
    RemediationAuthorizationResult,
    SafeRemediationAttempt,
} from './remediations.types';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ALLOWED_TARGETS = new Set(['auth-service', 'order-service', 'payment-service']);
const ACTIVE_STATUSES = [
    RemediationStatus.PENDING,
    RemediationStatus.RUNNING,
    RemediationStatus.VERIFICATION_PENDING,
];

@Injectable()
export class RemediationsService {
    constructor(
        private readonly dataSource: DataSource,
        private readonly policyService: RemediationPolicyService,
        @Inject(remediationConfig.KEY)
        private readonly config: RemediationConfig,
    ) {}

    async authorize(input: AuthorizeRemediationInput): Promise<RemediationAuthorizationResult> {
        if (!this.config.enabled) {
            return {
                authorized: false,
                code: 'REMEDIATION_DISABLED',
                reason: 'Automated remediation is disabled.',
            };
        }

        if (
            !input ||
            typeof input.incidentId !== 'string' ||
            !UUID_REGEX.test(input.incidentId) ||
            typeof input.targetService !== 'string' ||
            !ALLOWED_TARGETS.has(input.targetService) ||
            input.action !== RemediationAction.DEPLOYMENT_RESTART ||
            typeof input.idempotencyKey !== 'string' ||
            input.idempotencyKey.trim().length === 0 ||
            input.idempotencyKey.length > 200 ||
            !input.evidence
        ) {
            return {
                authorized: false,
                code: 'INVALID_REQUEST',
                reason: 'Invalid remediation authorization request.',
            };
        }

        const normalizedIncidentId = input.incidentId.trim().toLowerCase();

        try {
            return await this.dataSource.transaction(async (manager) => {
                await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
                    `remediation:${input.targetService}`,
                ]);

                const incident = await manager
                    .createQueryBuilder(Incident, 'incident')
                    .setLock('pessimistic_write')
                    .where('incident.id = :id', { id: normalizedIncidentId })
                    .getOne();

                if (!incident) {
                    return {
                        authorized: false,
                        code: 'INCIDENT_NOT_FOUND',
                        reason: 'Incident not found.',
                    };
                }

                if (incident.sourceService !== input.targetService) {
                    return {
                        authorized: false,
                        code: 'POLICY_REJECTED',
                        policyReasonCode: 'TARGET_MISMATCH',
                        reason: 'Target service does not match incident source service.',
                    };
                }

                const remRepo = manager.getRepository(RemediationAttempt);
                const existingKey = await remRepo.findOne({
                    where: { idempotencyKey: input.idempotencyKey },
                });

                if (existingKey) {
                    if (
                        existingKey.incidentId.toLowerCase() !== normalizedIncidentId ||
                        existingKey.targetService !== input.targetService ||
                        existingKey.action !== input.action
                    ) {
                        return {
                            authorized: false,
                            code: 'IDEMPOTENCY_CONFLICT',
                            reason: 'Idempotency key already used for a different operation.',
                        };
                    }
                    return {
                        authorized: false,
                        code: 'IDEMPOTENT_REPLAY',
                        reason: 'Existing remediation attempt returned.',
                        attempt: this.toSafeAttempt(existingKey),
                    };
                }

                const policy = this.policyService.evaluate({
                    incident,
                    targetService: input.targetService,
                    action: input.action,
                    evidence: input.evidence,
                });

                if (!policy.allowed) {
                    return {
                        authorized: false,
                        code: 'POLICY_REJECTED',
                        reason: policy.reason,
                        policyReasonCode: policy.reasonCode,
                    };
                }

                const activeAttempt = await remRepo.findOne({
                    where: {
                        targetService: input.targetService,
                        status: In(ACTIVE_STATUSES),
                    },
                });

                if (activeAttempt) {
                    return {
                        authorized: false,
                        code: 'ACTIVE_ATTEMPT_EXISTS',
                        reason: 'An active remediation attempt already exists for this service.',
                    };
                }

                const latestForCooldown = await remRepo
                    .createQueryBuilder('rem')
                    .where('rem.target_service = :targetService', { targetService: input.targetService })
                    .andWhere('rem.status != :skipped', { skipped: RemediationStatus.SKIPPED })
                    .orderBy('COALESCE(rem.restart_requested_at, rem.started_at, rem.created_at)', 'DESC')
                    .getOne();

                if (latestForCooldown) {
                    const refTime =
                        latestForCooldown.restartRequestedAt ??
                        latestForCooldown.startedAt ??
                        latestForCooldown.createdAt;
                    const elapsedMs = Date.now() - refTime.getTime();
                    if (elapsedMs < this.config.cooldownSeconds * 1000) {
                        return {
                            authorized: false,
                            code: 'COOLDOWN_ACTIVE',
                            reason: 'Service remediation cooldown is active.',
                        };
                    }
                }

                const nonSkippedCount = await remRepo.count({
                    where: {
                        incidentId: normalizedIncidentId,
                        status: Not(RemediationStatus.SKIPPED),
                    },
                });

                if (nonSkippedCount >= this.config.maxAttemptsPerIncident) {
                    return {
                        authorized: false,
                        code: 'MAX_ATTEMPTS_REACHED',
                        reason: 'Maximum remediation attempts reached for this incident.',
                    };
                }

                const maxRow = await remRepo
                    .createQueryBuilder('rem')
                    .select('COALESCE(MAX(rem.attempt_number), 0)', 'maxAttempt')
                    .where('rem.incident_id = :incidentId', { incidentId: normalizedIncidentId })
                    .getRawOne<{ maxAttempt: string | number }>();

                const nextAttemptNumber = Number(maxRow?.maxAttempt ?? 0) + 1;

                const created = remRepo.create({
                    incidentId: normalizedIncidentId,
                    targetService: input.targetService,
                    action: input.action,
                    status: RemediationStatus.PENDING,
                    attemptNumber: nextAttemptNumber,
                    idempotencyKey: input.idempotencyKey,
                    failureReason: null,
                    failureCode: null,
                    claimTokenHash: null,
                    leaseExpiresAt: null,
                    startedAt: null,
                    completedAt: null,
                    restartRequestedAt: null,
                    verificationDeadlineAt: null,
                });

                const saved = await remRepo.save(created);
                return {
                    authorized: true,
                    code: 'AUTHORIZED',
                    reason: 'Remediation attempt authorized.',
                    attempt: this.toSafeAttempt(saved),
                };
            });
        } catch (err: any) {
            const pgCode = err?.code ?? err?.driverError?.code;
            const constraint = err?.constraint ?? err?.driverError?.constraint;
            if (pgCode === '23505') {
                if (constraint === 'uq_remediation_attempts_active_target') {
                    return {
                        authorized: false,
                        code: 'ACTIVE_ATTEMPT_EXISTS',
                        reason: 'An active remediation attempt already exists for this service.',
                    };
                }
                if (constraint === 'uq_remediation_attempts_incident_attempt') {
                    return {
                        authorized: false,
                        code: 'CONCURRENCY_CONFLICT',
                        reason: 'Concurrent remediation attempt allocation conflict.',
                    };
                }
                if (constraint === 'uq_remediation_attempts_idempotency_key') {
                    const existing = await this.dataSource
                        .getRepository(RemediationAttempt)
                        .findOne({ where: { idempotencyKey: input.idempotencyKey } });
                    if (
                        existing &&
                        existing.incidentId.toLowerCase() === normalizedIncidentId &&
                        existing.targetService === input.targetService &&
                        existing.action === input.action
                    ) {
                        return {
                            authorized: false,
                            code: 'IDEMPOTENT_REPLAY',
                            reason: 'Existing remediation attempt returned.',
                            attempt: this.toSafeAttempt(existing),
                        };
                    }
                    return {
                        authorized: false,
                        code: 'IDEMPOTENCY_CONFLICT',
                        reason: 'Idempotency key conflict.',
                    };
                }
            }
            throw err;
        }
    }

    private toSafeAttempt(attempt: RemediationAttempt): SafeRemediationAttempt {
        return {
            id: attempt.id,
            incidentId: attempt.incidentId,
            targetService: attempt.targetService,
            action: attempt.action,
            status: attempt.status,
            attemptNumber: attempt.attemptNumber,
            failureCode: attempt.failureCode,
            createdAt: attempt.createdAt,
            updatedAt: attempt.updatedAt,
            startedAt: attempt.startedAt,
            completedAt: attempt.completedAt,
            restartRequestedAt: attempt.restartRequestedAt,
            verificationDeadlineAt: attempt.verificationDeadlineAt,
        };
    }
}
