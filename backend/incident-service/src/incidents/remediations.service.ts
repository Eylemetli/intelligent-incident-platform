import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, In, Not } from 'typeorm';
import { remediationConfig, type RemediationConfig } from '../config/remediation.config';
import {
    Incident,
    IncidentSeverity,
    IncidentSource,
    IncidentStatus,
} from './entities/incident.entity';
import {
    RemediationAction,
    RemediationAttempt,
    RemediationStatus,
} from './entities/remediation-attempt.entity';
import { RemediationPolicyService } from './remediation-policy.service';
import {
    ALLOWED_AMBIGUOUS_FAILURE_CODES,
    ALLOWED_DEFINITIVE_FAILURE_CODES,
    type AuthorizeRemediationInput,
    type ClaimRemediationInput,
    type ClaimRemediationResult,
    type RemediationAuthorizationResult,
    type RemediationOutcomeResult,
    type ReportAcceptedInput,
    type ReportAmbiguousInput,
    type ReportFailedInput,
    type SafeRemediationAttempt,
} from './remediations.types';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEX64_REGEX = /^[0-9a-f]{64}$/;
const ALLOWED_TARGETS = new Set(['auth-service', 'order-service', 'payment-service']);
const ACTIVE_STATUSES = [
    RemediationStatus.PENDING,
    RemediationStatus.RUNNING,
    RemediationStatus.VERIFICATION_PENDING,
];

const FAILURE_DESCRIPTIONS: Record<string, string> = {
    PRE_EXECUTION_VALIDATION_FAILED: 'Pre-execution validation failed before Kubernetes API request.',
    K8S_FORBIDDEN: 'Kubernetes API rejected the request as forbidden.',
    K8S_NOT_FOUND: 'Target Kubernetes deployment was not found.',
    K8S_CONFLICT_PRECONDITION: 'Kubernetes API rejected the request due to a precondition conflict.',
    K8S_BAD_REQUEST: 'Kubernetes API rejected the request as malformed.',
    K8S_REQUEST_TIMEOUT: 'Kubernetes API request timed out with unknown execution outcome.',
    K8S_CONNECTION_ERROR: 'Kubernetes API connection was interrupted with unknown execution outcome.',
    K8S_UNKNOWN_OUTCOME: 'Kubernetes API returned an unknown execution outcome.',
};

@Injectable()
export class RemediationsService {
    constructor(
        private readonly dataSource: DataSource,
        private readonly policyService: RemediationPolicyService,
        @Inject(remediationConfig.KEY)
        private readonly config: RemediationConfig,
    ) {}

    async getCandidates(): Promise<
        Array<{
            incidentId: string;
            targetService: string;
            action: RemediationAction;
            idempotencyKey: string;
        }>
    > {
        if (!this.config.enabled) {
            return [];
        }

        const incidents = await this.dataSource
            .getRepository(Incident)
            .createQueryBuilder('incident')
            .where('incident.source = :source', {
                source: IncidentSource.MONITORING,
            })
            .andWhere('incident.status IN (:...statuses)', {
                statuses: [IncidentStatus.OPEN, IncidentStatus.INVESTIGATING],
            })
            .andWhere('incident.severity IN (:...severities)', {
                severities: [IncidentSeverity.HIGH, IncidentSeverity.CRITICAL],
            })
            .andWhere('incident.alertName IN (:...alerts)', {
                alerts: ['ServiceDown', 'DeploymentUnavailable'],
            })
            .andWhere('incident.sourceService IN (:...targets)', {
                targets: ['auth-service', 'order-service', 'payment-service'],
            })
            .andWhere(
                `NOT EXISTS (
                    SELECT 1 FROM remediation_attempts r
                    WHERE r.incident_id = incident.id
                    AND r.status IN ('pending', 'running', 'verification_pending')
                )`,
            )
            .orderBy('incident.createdAt', 'ASC')
            .addOrderBy('incident.id', 'ASC')
            .limit(10)
            .getMany();

        return incidents.map((inc) => ({
            incidentId: inc.id,
            targetService: inc.sourceService,
            action: RemediationAction.DEPLOYMENT_RESTART,
            idempotencyKey: `rem:${inc.id}:1`,
        }));
    }

    async getAttemptById(attemptId: string): Promise<SafeRemediationAttempt> {
        const attempt = await this.dataSource
            .getRepository(RemediationAttempt)
            .findOne({ where: { id: attemptId } });

        if (!attempt) {
            throw new NotFoundException('Remediation attempt not found');
        }

        return this.toSafeAttempt(attempt);
    }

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

    async claim(input: ClaimRemediationInput): Promise<ClaimRemediationResult> {
        if (!this.config.enabled) {
            return {
                claimed: false,
                code: 'REMEDIATION_DISABLED',
                reason: 'Automated remediation is disabled.',
            };
        }

        if (!input || typeof input.attemptId !== 'string' || !UUID_REGEX.test(input.attemptId) || !input.evidence) {
            return {
                claimed: false,
                code: 'INVALID_REQUEST',
                reason: 'Invalid remediation claim request.',
            };
        }

        const normalizedAttemptId = input.attemptId.trim().toLowerCase();
        const initial = await this.dataSource
            .getRepository(RemediationAttempt)
            .findOne({ where: { id: normalizedAttemptId } });

        if (!initial) {
            return {
                claimed: false,
                code: 'ATTEMPT_NOT_FOUND',
                reason: 'Remediation attempt not found.',
            };
        }

        if (!ALLOWED_TARGETS.has(initial.targetService)) {
            return {
                claimed: false,
                code: 'POLICY_REJECTED',
                policyReasonCode: 'TARGET_NOT_ALLOWED',
                reason: 'Target service is not allowlisted.',
            };
        }

        return this.dataSource.transaction(async (manager) => {
            await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
                `remediation:${initial.targetService}`,
            ]);

            const incident = await manager
                .createQueryBuilder(Incident, 'incident')
                .setLock('pessimistic_write')
                .where('incident.id = :id', { id: initial.incidentId })
                .getOne();

            if (!incident || incident.sourceService !== initial.targetService) {
                return {
                    claimed: false,
                    code: 'POLICY_REJECTED',
                    policyReasonCode: 'TARGET_MISMATCH',
                    reason: 'Incident does not match remediation target.',
                };
            }

            const remRepo = manager.getRepository(RemediationAttempt);
            const attempt = await remRepo
                .createQueryBuilder('rem')
                .setLock('pessimistic_write')
                .where('rem.id = :id', { id: normalizedAttemptId })
                .getOne();

            if (!attempt) {
                return {
                    claimed: false,
                    code: 'ATTEMPT_NOT_FOUND',
                    reason: 'Remediation attempt not found.',
                };
            }

            if (
                attempt.incidentId !== initial.incidentId ||
                attempt.targetService !== initial.targetService ||
                attempt.action !== initial.action ||
                !ALLOWED_TARGETS.has(attempt.targetService)
            ) {
                return {
                    claimed: false,
                    code: 'POLICY_REJECTED',
                    policyReasonCode: 'TARGET_MISMATCH',
                    reason: 'Locked attempt identity does not match.',
                };
            }

            if (attempt.status !== RemediationStatus.PENDING) {
                return {
                    claimed: false,
                    code: 'INVALID_STATE',
                    reason: `Cannot claim attempt in ${attempt.status} state.`,
                };
            }

            const policy = this.policyService.evaluate({
                incident,
                targetService: attempt.targetService,
                action: attempt.action,
                evidence: input.evidence,
            });

            if (!policy.allowed) {
                return {
                    claimed: false,
                    code: 'POLICY_REJECTED',
                    policyReasonCode: policy.reasonCode,
                    reason: policy.reason,
                };
            }

            const now = new Date();
            const claimToken = randomBytes(32).toString('hex');
            const claimTokenHash = createHash('sha256').update(claimToken).digest('hex');

            attempt.status = RemediationStatus.RUNNING;
            attempt.startedAt = now;
            attempt.leaseExpiresAt = new Date(now.getTime() + this.config.claimLeaseSeconds * 1000);
            attempt.claimTokenHash = claimTokenHash;

            const saved = await remRepo.save(attempt);
            return {
                claimed: true,
                code: 'CLAIMED',
                reason: 'Remediation attempt claimed.',
                attempt: this.toSafeAttempt(saved),
                claimToken,
            };
        });
    }

    async reportAccepted(input: ReportAcceptedInput): Promise<RemediationOutcomeResult> {
        if (
            !input ||
            typeof input.attemptId !== 'string' ||
            !UUID_REGEX.test(input.attemptId) ||
            typeof input.claimToken !== 'string' ||
            !HEX64_REGEX.test(input.claimToken)
        ) {
            return { recorded: false, code: 'INVALID_REQUEST', reason: 'Invalid acceptance report.' };
        }

        const normalizedId = input.attemptId.trim().toLowerCase();
        return this.dataSource.transaction(async (manager) => {
            const attempt = await manager
                .getRepository(RemediationAttempt)
                .createQueryBuilder('rem')
                .addSelect('rem.claimTokenHash')
                .setLock('pessimistic_write')
                .where('rem.id = :id', { id: normalizedId })
                .getOne();

            if (!attempt) {
                return { recorded: false, code: 'ATTEMPT_NOT_FOUND', reason: 'Remediation attempt not found.' };
            }

            if (!this.verifyClaimToken(input.claimToken, attempt.claimTokenHash)) {
                return { recorded: false, code: 'INVALID_CLAIM_TOKEN', reason: 'Invalid claim token.' };
            }

            if (attempt.status === RemediationStatus.VERIFICATION_PENDING) {
                return {
                    recorded: true,
                    code: 'IDEMPOTENT_REPLAY',
                    reason: 'PATCH acceptance already recorded.',
                    attempt: this.toSafeAttempt(attempt),
                };
            }

            if (attempt.status !== RemediationStatus.RUNNING) {
                return {
                    recorded: false,
                    code: attempt.status === RemediationStatus.FAILED ? 'OUTCOME_CONFLICT' : 'INVALID_STATE',
                    reason: `Cannot record acceptance in ${attempt.status} state.`,
                };
            }

            attempt.status = RemediationStatus.VERIFICATION_PENDING;
            attempt.restartRequestedAt = new Date();
            attempt.failureCode = null;
            attempt.failureReason = null;
            const saved = await manager.getRepository(RemediationAttempt).save(attempt);

            return {
                recorded: true,
                code: 'PATCH_ACCEPTED',
                reason: 'Kubernetes PATCH acceptance recorded.',
                attempt: this.toSafeAttempt(saved),
            };
        });
    }

    async reportFailed(input: ReportFailedInput): Promise<RemediationOutcomeResult> {
        if (
            !input ||
            typeof input.attemptId !== 'string' ||
            !UUID_REGEX.test(input.attemptId) ||
            typeof input.claimToken !== 'string' ||
            !HEX64_REGEX.test(input.claimToken) ||
            !ALLOWED_DEFINITIVE_FAILURE_CODES.has(input.failureCode)
        ) {
            return { recorded: false, code: 'INVALID_REQUEST', reason: 'Invalid failure report.' };
        }

        const normalizedId = input.attemptId.trim().toLowerCase();
        return this.dataSource.transaction(async (manager) => {
            const attempt = await manager
                .getRepository(RemediationAttempt)
                .createQueryBuilder('rem')
                .addSelect('rem.claimTokenHash')
                .setLock('pessimistic_write')
                .where('rem.id = :id', { id: normalizedId })
                .getOne();

            if (!attempt) {
                return { recorded: false, code: 'ATTEMPT_NOT_FOUND', reason: 'Remediation attempt not found.' };
            }

            if (!this.verifyClaimToken(input.claimToken, attempt.claimTokenHash)) {
                return { recorded: false, code: 'INVALID_CLAIM_TOKEN', reason: 'Invalid claim token.' };
            }

            if (attempt.status === RemediationStatus.FAILED) {
                if (attempt.failureCode === input.failureCode) {
                    return {
                        recorded: true,
                        code: 'IDEMPOTENT_REPLAY',
                        reason: 'Definitive failure already recorded.',
                        attempt: this.toSafeAttempt(attempt),
                    };
                }
                return {
                    recorded: false,
                    code: 'OUTCOME_CONFLICT',
                    reason: 'Attempt already failed with a different failure code.',
                };
            }

            if (attempt.status !== RemediationStatus.RUNNING) {
                return {
                    recorded: false,
                    code: attempt.status === RemediationStatus.VERIFICATION_PENDING ? 'OUTCOME_CONFLICT' : 'INVALID_STATE',
                    reason: `Cannot record failure in ${attempt.status} state.`,
                };
            }

            if (attempt.failureCode && ALLOWED_AMBIGUOUS_FAILURE_CODES.has(attempt.failureCode)) {
                return {
                    recorded: false,
                    code: 'OUTCOME_CONFLICT',
                    reason: 'Cannot record definitive failure after an ambiguous execution outcome.',
                };
            }

            attempt.status = RemediationStatus.FAILED;
            attempt.completedAt = new Date();
            attempt.failureCode = input.failureCode;
            attempt.failureReason = FAILURE_DESCRIPTIONS[input.failureCode] ?? null;
            const saved = await manager.getRepository(RemediationAttempt).save(attempt);

            return {
                recorded: true,
                code: 'DEFINITIVE_FAILURE_RECORDED',
                reason: 'Definitive remediation failure recorded.',
                attempt: this.toSafeAttempt(saved),
            };
        });
    }

    async reportAmbiguous(input: ReportAmbiguousInput): Promise<RemediationOutcomeResult> {
        if (
            !input ||
            typeof input.attemptId !== 'string' ||
            !UUID_REGEX.test(input.attemptId) ||
            typeof input.claimToken !== 'string' ||
            !HEX64_REGEX.test(input.claimToken) ||
            !ALLOWED_AMBIGUOUS_FAILURE_CODES.has(input.failureCode)
        ) {
            return { recorded: false, code: 'INVALID_REQUEST', reason: 'Invalid ambiguous outcome report.' };
        }

        const normalizedId = input.attemptId.trim().toLowerCase();
        return this.dataSource.transaction(async (manager) => {
            const attempt = await manager
                .getRepository(RemediationAttempt)
                .createQueryBuilder('rem')
                .addSelect('rem.claimTokenHash')
                .setLock('pessimistic_write')
                .where('rem.id = :id', { id: normalizedId })
                .getOne();

            if (!attempt) {
                return { recorded: false, code: 'ATTEMPT_NOT_FOUND', reason: 'Remediation attempt not found.' };
            }

            if (!this.verifyClaimToken(input.claimToken, attempt.claimTokenHash)) {
                return { recorded: false, code: 'INVALID_CLAIM_TOKEN', reason: 'Invalid claim token.' };
            }

            if (attempt.status !== RemediationStatus.RUNNING) {
                return {
                    recorded: false,
                    code: 'INVALID_STATE',
                    reason: `Cannot record ambiguous outcome in ${attempt.status} state.`,
                };
            }

            if (attempt.failureCode) {
                if (attempt.failureCode === input.failureCode) {
                    return {
                        recorded: true,
                        code: 'IDEMPOTENT_REPLAY',
                        reason: 'Ambiguous outcome already recorded.',
                        attempt: this.toSafeAttempt(attempt),
                    };
                }
                return {
                    recorded: false,
                    code: 'OUTCOME_CONFLICT',
                    reason: 'Ambiguous outcome already recorded with a different failure code.',
                };
            }

            attempt.failureCode = input.failureCode;
            attempt.failureReason = FAILURE_DESCRIPTIONS[input.failureCode] ?? null;
            const saved = await manager.getRepository(RemediationAttempt).save(attempt);

            return {
                recorded: true,
                code: 'AMBIGUOUS_OUTCOME_RECORDED',
                reason: 'Ambiguous execution outcome recorded; attempt remains blocking.',
                attempt: this.toSafeAttempt(saved),
            };
        });
    }

    private verifyClaimToken(providedToken: string, storedHash: string | null): boolean {
        if (!HEX64_REGEX.test(providedToken) || !storedHash || !HEX64_REGEX.test(storedHash)) {
            return false;
        }
        const computedHash = createHash('sha256').update(providedToken).digest('hex');
        const a = Buffer.from(computedHash, 'hex');
        const b = Buffer.from(storedHash, 'hex');
        if (a.length !== b.length) {
            return false;
        }
        return timingSafeEqual(a, b);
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
            leaseExpiresAt: attempt.leaseExpiresAt,
        };
    }
}
