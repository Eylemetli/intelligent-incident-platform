import { createHash } from 'node:crypto';
import { IncidentSeverity, IncidentSource, IncidentStatus } from './entities/incident.entity';
import { RemediationAction, RemediationStatus } from './entities/remediation-attempt.entity';
import { RemediationPolicyService } from './remediation-policy.service';
import { RemediationsService } from './remediations.service';
import type { RemediationEvidence } from './remediation-policy.types';

describe('RemediationsService', () => {
    const incId = '550e8400-e29b-41d4-a716-446655440001';
    const fixedStartsAt = new Date('2026-12-31T19:55:00.000Z');
    const makeEvidence = (): RemediationEvidence => {
        const fresh = new Date();
        return {
            targetService: 'order-service',
            deploymentNamespace: 'incidentops',
            deploymentName: 'order-service',
            alertName: 'ServiceDown',
            alertFingerprint: 'fp-1',
            alertStartsAt: fixedStartsAt,
            alertFiring: true,
            alertObservedAt: fresh,
            liveness: { state: 'unhealthy', observedAt: fresh },
            readiness: { state: 'unhealthy', observedAt: fresh },
            independentFailureObserved: { state: 'unhealthy', observedAt: fresh },
            deployment: {
                desiredReplicas: 1,
                availableReplicas: 0,
                rolloutInProgress: false,
                scalingInProgress: false,
                terminating: false,
                observedAt: fresh,
            },
            postgres: { state: 'healthy', observedAt: fresh },
            node: {
                ready: 'healthy',
                memoryPressure: 'healthy',
                diskPressure: 'healthy',
                pidPressure: 'healthy',
                observedAt: fresh,
            },
            peerServices: {
                'auth-service': { state: 'healthy', observedAt: fresh },
                'payment-service': { state: 'healthy', observedAt: fresh },
                'incident-service': { state: 'healthy', observedAt: fresh },
            },
        };
    };

    const makeHarness = (enabled = true) => {
        const cfg = {
            enabled,
            cooldownSeconds: 900,
            maxAttemptsPerIncident: 1,
            evidenceMaxAgeSeconds: 60,
            claimLeaseSeconds: 60,
            warnings: [],
        };
        const policy = new RemediationPolicyService(cfg);

        const incidentQb: any = {
            setLock: jest.fn().mockReturnThis(),
            where: jest.fn().mockReturnThis(),
            getOne: jest.fn().mockResolvedValue({
                id: incId,
                source: IncidentSource.MONITORING,
                status: IncidentStatus.OPEN,
                severity: IncidentSeverity.CRITICAL,
                sourceService: 'order-service',
                alertName: 'ServiceDown',
                alertFingerprint: 'fp-1',
                alertStartsAt: fixedStartsAt,
            }),
        };

        const remQb: any = {
            where: jest.fn().mockReturnThis(),
            andWhere: jest.fn().mockReturnThis(),
            orderBy: jest.fn().mockReturnThis(),
            select: jest.fn().mockReturnThis(),
            addSelect: jest.fn().mockReturnThis(),
            setLock: jest.fn().mockReturnThis(),
            getOne: jest.fn().mockResolvedValue(null),
            getRawOne: jest.fn().mockResolvedValue({ maxAttempt: 0 }),
        };

        const remRepo: any = {
            findOne: jest.fn().mockResolvedValue(null),
            count: jest.fn().mockResolvedValue(0),
            createQueryBuilder: jest.fn(() => remQb),
            create: jest.fn((d) => ({ id: 'rem-1', ...d })),
            save: jest.fn(async (d) => d),
        };

        const manager: any = {
            query: jest.fn().mockResolvedValue([]),
            createQueryBuilder: jest.fn(() => incidentQb),
            getRepository: jest.fn(() => remRepo),
        };

        const dataSource: any = {
            transaction: jest.fn(async (cb: any) => cb(manager)),
            getRepository: jest.fn(() => remRepo),
        };

        const service = new RemediationsService(dataSource, policy, cfg);
        return { service, dataSource, manager, remRepo, remQb, incidentQb };
    };

    it('authorizes and persists a pending attempt with advisory lock', async () => {
        const { service, manager, remRepo } = makeHarness(true);
        const res = await service.authorize({
            incidentId: incId,
            targetService: 'order-service',
            action: RemediationAction.DEPLOYMENT_RESTART,
            idempotencyKey: 'key-1',
            evidence: makeEvidence(),
        });

        expect(res.authorized).toBe(true);
        expect(res.code).toBe('AUTHORIZED');
        expect(res.attempt?.status).toBe(RemediationStatus.PENDING);
        expect(res.attempt?.attemptNumber).toBe(1);
        expect((res.attempt as any)?.claimTokenHash).toBeUndefined();
        expect(manager.query).toHaveBeenCalledWith('SELECT pg_advisory_xact_lock(hashtext($1))', ['remediation:order-service']);
        expect(remRepo.save).toHaveBeenCalledTimes(1);
    });

    it('rejects when feature flag is disabled without opening a transaction', async () => {
        const { service, dataSource } = makeHarness(false);
        const res = await service.authorize({
            incidentId: incId,
            targetService: 'order-service',
            action: RemediationAction.DEPLOYMENT_RESTART,
            idempotencyKey: 'key-1',
            evidence: makeEvidence(),
        });
        expect(res.authorized).toBe(false);
        expect(res.code).toBe('REMEDIATION_DISABLED');
        expect(dataSource.transaction).not.toHaveBeenCalled();
    });

    it('rejects invalid request inputs', async () => {
        const { service } = makeHarness(true);
        const res = await service.authorize({
            incidentId: 'not-a-uuid',
            targetService: 'incident-service',
            action: RemediationAction.DEPLOYMENT_RESTART,
            idempotencyKey: '',
            evidence: makeEvidence(),
        });
        expect(res.authorized).toBe(false);
        expect(res.code).toBe('INVALID_REQUEST');
    });

    it('returns INCIDENT_NOT_FOUND when incident does not exist', async () => {
        const { service, incidentQb } = makeHarness(true);
        incidentQb.getOne.mockResolvedValueOnce(null);
        const res = await service.authorize({
            incidentId: incId,
            targetService: 'order-service',
            action: RemediationAction.DEPLOYMENT_RESTART,
            idempotencyKey: 'key-1',
            evidence: makeEvidence(),
        });
        expect(res.code).toBe('INCIDENT_NOT_FOUND');
    });

    it('handles idempotent replay and idempotency conflict', async () => {
        const { service, remRepo } = makeHarness(true);
        remRepo.findOne.mockResolvedValueOnce({
            id: 'rem-existing',
            incidentId: incId,
            targetService: 'order-service',
            action: RemediationAction.DEPLOYMENT_RESTART,
            status: RemediationStatus.PENDING,
            claimTokenHash: 'secret-hash',
        });
        const replay = await service.authorize({
            incidentId: incId,
            targetService: 'order-service',
            action: RemediationAction.DEPLOYMENT_RESTART,
            idempotencyKey: 'key-1',
            evidence: makeEvidence(),
        });
        expect(replay.authorized).toBe(false);
        expect(replay.code).toBe('IDEMPOTENT_REPLAY');
        expect((replay.attempt as any)?.claimTokenHash).toBeUndefined();
        expect((replay.attempt as any)?.idempotencyKey).toBeUndefined();

        remRepo.findOne.mockResolvedValueOnce({
            id: 'rem-other',
            incidentId: '550e8400-e29b-41d4-a716-446655440099',
            targetService: 'order-service',
            action: RemediationAction.DEPLOYMENT_RESTART,
        });
        const conflict = await service.authorize({
            incidentId: incId,
            targetService: 'order-service',
            action: RemediationAction.DEPLOYMENT_RESTART,
            idempotencyKey: 'key-1',
            evidence: makeEvidence(),
        });
        expect(conflict.authorized).toBe(false);
        expect(conflict.code).toBe('IDEMPOTENCY_CONFLICT');
    });

    it('blocks when active attempt or cooldown or max attempts exist', async () => {
        const { service, remRepo, remQb } = makeHarness(true);
        remRepo.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'active-1', status: RemediationStatus.RUNNING });
        const active = await service.authorize({
            incidentId: incId,
            targetService: 'order-service',
            action: RemediationAction.DEPLOYMENT_RESTART,
            idempotencyKey: 'key-2',
            evidence: makeEvidence(),
        });
        expect(active.code).toBe('ACTIVE_ATTEMPT_EXISTS');

        remRepo.findOne.mockResolvedValue(null);
        remQb.getOne.mockResolvedValueOnce({ createdAt: new Date(Date.now() - 10_000), startedAt: null, restartRequestedAt: null });
        const cool = await service.authorize({
            incidentId: incId,
            targetService: 'order-service',
            action: RemediationAction.DEPLOYMENT_RESTART,
            idempotencyKey: 'key-3',
            evidence: makeEvidence(),
        });
        expect(cool.code).toBe('COOLDOWN_ACTIVE');

        remQb.getOne.mockResolvedValueOnce(null);
        remRepo.count.mockResolvedValueOnce(1);
        const max = await service.authorize({
            incidentId: incId,
            targetService: 'order-service',
            action: RemediationAction.DEPLOYMENT_RESTART,
            idempotencyKey: 'key-4',
            evidence: makeEvidence(),
        });
        expect(max.code).toBe('MAX_ATTEMPTS_REACHED');
    });

    it('handles PostgreSQL 23505 active_target conflict cleanly', async () => {
        const { service, dataSource } = makeHarness(true);
        dataSource.transaction.mockRejectedValueOnce({
            code: '23505',
            constraint: 'uq_remediation_attempts_active_target',
        });
        const res = await service.authorize({
            incidentId: incId,
            targetService: 'order-service',
            action: RemediationAction.DEPLOYMENT_RESTART,
            idempotencyKey: 'key-5',
            evidence: makeEvidence(),
        });
        expect(res.authorized).toBe(false);
        expect(res.code).toBe('ACTIVE_ATTEMPT_EXISTS');
    });

    it('handles PostgreSQL 23505 incident_attempt conflict cleanly', async () => {
        const { service, dataSource } = makeHarness(true);
        dataSource.transaction.mockRejectedValueOnce({
            code: '23505',
            constraint: 'uq_remediation_attempts_incident_attempt',
        });
        const res = await service.authorize({
            incidentId: incId,
            targetService: 'order-service',
            action: RemediationAction.DEPLOYMENT_RESTART,
            idempotencyKey: 'key-6',
            evidence: makeEvidence(),
        });
        expect(res.authorized).toBe(false);
        expect(res.code).toBe('CONCURRENCY_CONFLICT');
    });

    it('claims pending attempt, persists SHA-256 hash, and returns one-time plaintext token', async () => {
        const { service, remRepo, remQb } = makeHarness(true);
        const attemptId = '550e8400-e29b-41d4-a716-446655440010';
        const pendingAttempt = {
            id: attemptId,
            incidentId: incId,
            targetService: 'order-service',
            action: RemediationAction.DEPLOYMENT_RESTART,
            status: RemediationStatus.PENDING,
            attemptNumber: 1,
        };
        remRepo.findOne.mockResolvedValueOnce(pendingAttempt);
        remQb.getOne.mockResolvedValueOnce({ ...pendingAttempt });

        const res = await service.claim({ attemptId, evidence: makeEvidence() });

        expect(res.claimed).toBe(true);
        if (!res.claimed) {
            throw new Error('Expected claim to succeed');
        }
        expect(res.code).toBe('CLAIMED');
        expect(res.claimToken).toMatch(/^[0-9a-f]{64}$/);
        expect(res.attempt.status).toBe(RemediationStatus.RUNNING);
        expect((res.attempt as any).claimTokenHash).toBeUndefined();

        const savedArg = remRepo.save.mock.calls[0][0];
        const expectedHash = createHash('sha256').update(res.claimToken).digest('hex');
        expect(savedArg.claimTokenHash).toBe(expectedHash);
    });

    it('rejects claim when disabled or attempt is not pending', async () => {
        const attemptId = '550e8400-e29b-41d4-a716-446655440010';
        const disabled = makeHarness(false);
        expect((await disabled.service.claim({ attemptId, evidence: makeEvidence() })).code).toBe('REMEDIATION_DISABLED');

        const { service, remRepo, remQb } = makeHarness(true);
        const runningAttempt = {
            id: attemptId,
            incidentId: incId,
            targetService: 'order-service',
            action: RemediationAction.DEPLOYMENT_RESTART,
            status: RemediationStatus.RUNNING,
        };
        remRepo.findOne.mockResolvedValueOnce(runningAttempt);
        remQb.getOne.mockResolvedValueOnce(runningAttempt);
        expect((await service.claim({ attemptId, evidence: makeEvidence() })).code).toBe('INVALID_STATE');
    });

    it('records PATCH acceptance, definitive failure, and ambiguous outcome with token verification', async () => {
        const attemptId = '550e8400-e29b-41d4-a716-446655440010';
        const token = 'a'.repeat(64);
        const tokenHash = createHash('sha256').update(token).digest('hex');

        const { service, remQb } = makeHarness(true);
        expect((await service.reportAccepted({ attemptId, claimToken: 'wrong' })).code).toBe('INVALID_REQUEST');

        remQb.getOne.mockResolvedValueOnce({
            id: attemptId,
            incidentId: incId,
            targetService: 'order-service',
            action: RemediationAction.DEPLOYMENT_RESTART,
            status: RemediationStatus.RUNNING,
            claimTokenHash: tokenHash,
        });
        expect((await service.reportAccepted({ attemptId, claimToken: 'b'.repeat(64) })).code).toBe('INVALID_CLAIM_TOKEN');

        remQb.getOne.mockResolvedValueOnce({
            id: attemptId,
            incidentId: incId,
            targetService: 'order-service',
            action: RemediationAction.DEPLOYMENT_RESTART,
            status: RemediationStatus.RUNNING,
            claimTokenHash: tokenHash,
        });
        const accepted = await service.reportAccepted({ attemptId, claimToken: token });
        expect(accepted.recorded).toBe(true);
        expect(accepted.code).toBe('PATCH_ACCEPTED');
        expect(accepted.attempt?.status).toBe(RemediationStatus.VERIFICATION_PENDING);
        expect(accepted.attempt?.completedAt).toBeUndefined();

        remQb.getOne.mockResolvedValueOnce({
            id: attemptId,
            incidentId: incId,
            targetService: 'order-service',
            action: RemediationAction.DEPLOYMENT_RESTART,
            status: RemediationStatus.RUNNING,
            claimTokenHash: tokenHash,
        });
        const ambig = await service.reportAmbiguous({
            attemptId,
            claimToken: token,
            failureCode: 'K8S_REQUEST_TIMEOUT',
        });
        expect(ambig.recorded).toBe(true);
        expect(ambig.code).toBe('AMBIGUOUS_OUTCOME_RECORDED');
        expect(ambig.attempt?.status).toBe(RemediationStatus.RUNNING);

        remQb.getOne.mockResolvedValueOnce({
            id: attemptId,
            incidentId: incId,
            targetService: 'order-service',
            action: RemediationAction.DEPLOYMENT_RESTART,
            status: RemediationStatus.RUNNING,
            failureCode: 'K8S_REQUEST_TIMEOUT',
            claimTokenHash: tokenHash,
        });
        expect((await service.reportFailed({ attemptId, claimToken: token, failureCode: 'K8S_FORBIDDEN' })).code).toBe('OUTCOME_CONFLICT');
    });

    it('transitions running attempt to failed with server-controlled description', async () => {
        const attemptId = '550e8400-e29b-41d4-a716-446655440010';
        const token = 'a'.repeat(64);
        const tokenHash = createHash('sha256').update(token).digest('hex');
        const { service, remRepo, remQb } = makeHarness(true);

        remQb.getOne.mockResolvedValueOnce({
            id: attemptId,
            incidentId: incId,
            targetService: 'order-service',
            action: RemediationAction.DEPLOYMENT_RESTART,
            status: RemediationStatus.RUNNING,
            claimTokenHash: tokenHash,
        });

        const res = await service.reportFailed({
            attemptId,
            claimToken: token,
            failureCode: 'K8S_FORBIDDEN',
        });

        expect(res.recorded).toBe(true);
        expect(res.code).toBe('DEFINITIVE_FAILURE_RECORDED');
        expect(res.attempt?.status).toBe(RemediationStatus.FAILED);
        expect(res.attempt?.completedAt).toBeInstanceOf(Date);
        expect(res.attempt?.failureCode).toBe('K8S_FORBIDDEN');
        expect(remRepo.save.mock.calls[0][0].failureReason).toBe(
            'Kubernetes API rejected the request as forbidden.',
        );
    });

    it('getAttemptById returns safe attempt even when REMEDIATION_ENABLED is false', async () => {
        const attemptId = '550e8400-e29b-41d4-a716-446655440099';
        const incidentId = '550e8400-e29b-41d4-a716-446655440098';
        const disabledConfig = {
            enabled: false,
            cooldownSeconds: 900,
            maxAttemptsPerIncident: 1,
            evidenceMaxAgeSeconds: 60,
            claimLeaseSeconds: 60,
        };
        const findOne = jest.fn().mockResolvedValue({
            id: attemptId,
            incidentId,
            targetService: 'order-service',
            action: RemediationAction.DEPLOYMENT_RESTART,
            attemptNumber: 1,
            status: RemediationStatus.FAILED,
            idempotencyKey: 'secret-idem-key',
            claimTokenHash: 'a'.repeat(64),
            failureCode: 'K8S_NOT_FOUND',
            failureReason: 'raw internal reason',
            restartRequestedAt: null,
            leaseExpiresAt: null,
            completedAt: new Date('2027-01-01T12:00:00.000Z'),
            createdAt: new Date('2027-01-01T11:59:00.000Z'),
            updatedAt: new Date('2027-01-01T12:00:00.000Z'),
        });
        const readDataSource = {
            getRepository: jest.fn().mockReturnValue({ findOne }),
            transaction: jest.fn(),
        } as unknown as DataSource;
        const readService = new RemediationsService(
            readDataSource,
            {} as RemediationPolicyService,
            disabledConfig,
        );

        const result = await readService.getAttemptById(attemptId);

        expect(findOne).toHaveBeenCalledWith({ where: { id: attemptId } });
        expect(readDataSource.transaction).not.toHaveBeenCalled();
        expect(result.id).toBe(attemptId);
        expect(result).not.toHaveProperty('claimTokenHash');
        expect(result).not.toHaveProperty('idempotencyKey');
        expect(result).not.toHaveProperty('failureReason');
    });

    it('getAttemptById throws NotFoundException when attempt does not exist', async () => {
        const attemptId = '550e8400-e29b-41d4-a716-446655440099';
        const findOne = jest.fn().mockResolvedValue(null);
        const readDataSource = {
            getRepository: jest.fn().mockReturnValue({ findOne }),
        } as unknown as DataSource;
        const readService = new RemediationsService(
            readDataSource,
            {} as RemediationPolicyService,
            {
                enabled: false,
                cooldownSeconds: 900,
                maxAttemptsPerIncident: 1,
                evidenceMaxAgeSeconds: 60,
                claimLeaseSeconds: 60,
            },
        );

        await expect(readService.getAttemptById(attemptId)).rejects.toThrow(
            'Remediation attempt not found',
        );
    });

    it('getCandidates returns [] when REMEDIATION_ENABLED is false', async () => {
        const readDataSource = {
            getRepository: jest.fn(),
        } as unknown as DataSource;
        const readService = new RemediationsService(
            readDataSource,
            {} as RemediationPolicyService,
            {
                enabled: false,
                cooldownSeconds: 900,
                maxAttemptsPerIncident: 1,
                evidenceMaxAgeSeconds: 60,
                claimLeaseSeconds: 60,
                warnings: [],
            },
        );

        await expect(readService.getCandidates()).resolves.toEqual([]);
        expect(readDataSource.getRepository).not.toHaveBeenCalled();
    });
});
