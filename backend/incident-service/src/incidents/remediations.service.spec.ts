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
});
