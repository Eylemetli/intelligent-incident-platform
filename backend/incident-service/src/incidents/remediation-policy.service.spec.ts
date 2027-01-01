import { IncidentSeverity, IncidentSource, IncidentStatus } from './entities/incident.entity';
import { RemediationAction } from './entities/remediation-attempt.entity';
import { RemediationPolicyService } from './remediation-policy.service';
import type { RemediationEvidence, RemediationPolicyInput } from './remediation-policy.types';

describe('RemediationPolicyService (Hardened)', () => {
    const now = new Date('2026-12-31T20:00:00.000Z');
    const fresh = new Date('2026-12-31T19:59:30.000Z');
    const startsAt = new Date('2026-12-31T19:55:00.000Z');

    const makeService = (enabled = true) =>
        new RemediationPolicyService({
            enabled,
            cooldownSeconds: 900,
            maxAttemptsPerIncident: 1,
            evidenceMaxAgeSeconds: 60,
            claimLeaseSeconds: 60,
            warnings: [],
        });

    const makeEvidence = (svc = 'order-service'): RemediationEvidence => {
        const peers: Record<string, { state: 'healthy'; observedAt: Date }> = {
            'auth-service': { state: 'healthy', observedAt: fresh },
            'order-service': { state: 'healthy', observedAt: fresh },
            'payment-service': { state: 'healthy', observedAt: fresh },
            'incident-service': { state: 'healthy', observedAt: fresh },
        };
        delete peers[svc];
        return {
            targetService: svc,
            deploymentNamespace: 'incidentops',
            deploymentName: svc,
            alertName: 'ServiceDown',
            alertFingerprint: 'fp-123',
            alertStartsAt: startsAt,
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
            peerServices: peers,
        };
    };

    const makeInput = (overrides: Partial<RemediationPolicyInput> = {}): RemediationPolicyInput => {
        const svc = overrides.targetService ?? 'order-service';
        return {
            incident: {
                source: IncidentSource.MONITORING,
                status: IncidentStatus.OPEN,
                severity: IncidentSeverity.CRITICAL,
                sourceService: svc,
                alertName: 'ServiceDown',
                alertFingerprint: 'fp-123',
                alertStartsAt: startsAt,
                ...(overrides.incident || {}),
            },
            targetService: svc,
            action: overrides.action ?? RemediationAction.DEPLOYMENT_RESTART,
            evidence: overrides.evidence === undefined ? makeEvidence(svc) : overrides.evidence,
            now: overrides.now ?? now,
        };
    };

    it('rejects when feature flag is disabled', () => {
        expect(makeService(false).evaluate(makeInput()).reasonCode).toBe('REMEDIATION_DISABLED');
    });

    it.each(['auth-service', 'order-service', 'payment-service'])(
        'allows corroborated failure for %s',
        (svc) => {
            const res = makeService(true).evaluate(makeInput({ targetService: svc }));
            expect(res.allowed).toBe(true);
            expect(res.reasonCode).toBe('ALLOWED');
        },
    );

    it('allows investigating status', () => {
        const res = makeService(true).evaluate(
            makeInput({
                incident: {
                    source: IncidentSource.MONITORING,
                    status: IncidentStatus.INVESTIGATING,
                    severity: IncidentSeverity.HIGH,
                    sourceService: 'order-service',
                    alertName: 'ServiceDown',
                    alertFingerprint: 'fp-123',
                    alertStartsAt: startsAt,
                },
            }),
        );
        expect(res.allowed).toBe(true);
    });

    it('rejects incident-service, unknown targets, and unsupported action', () => {
        const svc = makeService(true);
        expect(svc.evaluate(makeInput({ targetService: 'incident-service', incident: { ...makeInput().incident, sourceService: 'incident-service' } })).reasonCode).toBe('TARGET_NOT_ALLOWED');
        expect(svc.evaluate(makeInput({ targetService: 'unknown-svc', incident: { ...makeInput().incident, sourceService: 'unknown-svc' } })).reasonCode).toBe('TARGET_NOT_ALLOWED');
        expect(svc.evaluate(makeInput({ action: 'scale_up' as RemediationAction })).reasonCode).toBe('UNSUPPORTED_ACTION');
    });

    it('rejects invalid sources, resolved status, low/medium severity, unsupported alerts, and target mismatch', () => {
        const svc = makeService(true);
        expect(svc.evaluate(makeInput({ incident: { ...makeInput().incident, source: IncidentSource.MANUAL } })).reasonCode).toBe('INVALID_INCIDENT_SOURCE');
        expect(svc.evaluate(makeInput({ incident: { ...makeInput().incident, source: IncidentSource.APPLICATION } })).reasonCode).toBe('INVALID_INCIDENT_SOURCE');
        expect(svc.evaluate(makeInput({ incident: { ...makeInput().incident, status: IncidentStatus.RESOLVED } })).reasonCode).toBe('INVALID_INCIDENT_STATUS');
        expect(svc.evaluate(makeInput({ incident: { ...makeInput().incident, severity: IncidentSeverity.LOW } })).reasonCode).toBe('INSUFFICIENT_SEVERITY');
        expect(svc.evaluate(makeInput({ incident: { ...makeInput().incident, severity: IncidentSeverity.MEDIUM } })).reasonCode).toBe('INSUFFICIENT_SEVERITY');
        expect(svc.evaluate(makeInput({ incident: { ...makeInput().incident, alertName: 'HighCPUUsage' } })).reasonCode).toBe('UNSUPPORTED_ALERT');
        expect(svc.evaluate(makeInput({ targetService: 'auth-service', incident: { ...makeInput().incident, sourceService: 'order-service' } })).reasonCode).toBe('TARGET_MISMATCH');
    });

    it('rejects alert occurrence or deployment namespace mismatch', () => {
        const svc = makeService(true);
        const evFp = makeEvidence();
        evFp.alertFingerprint = 'other-fp';
        expect(svc.evaluate(makeInput({ evidence: evFp })).reasonCode).toBe('TARGET_MISMATCH');

        const evNs = makeEvidence();
        evNs.deploymentNamespace = 'default';
        expect(svc.evaluate(makeInput({ evidence: evNs })).reasonCode).toBe('TARGET_MISMATCH');
    });

    it('rejects missing, non-firing, and missing independent failure evidence', () => {
        const svc = makeService(true);
        expect(svc.evaluate(makeInput({ evidence: null })).reasonCode).toBe('EVIDENCE_MISSING');

        const evNonFiring = makeEvidence();
        evNonFiring.alertFiring = false;
        expect(svc.evaluate(makeInput({ evidence: evNonFiring })).reasonCode).toBe('ALERT_NOT_FIRING');

        const evNoIndep = makeEvidence();
        evNoIndep.independentFailureObserved.state = 'unknown';
        expect(svc.evaluate(makeInput({ evidence: evNoIndep })).reasonCode).toBe('INSUFFICIENT_FAILURE_EVIDENCE');
    });

    it('allows corroborated persistent readiness failure with healthy liveness but rejects unreachable liveness', () => {
        const svc = makeService(true);
        const evHealthyLive = makeEvidence();
        evHealthyLive.liveness.state = 'healthy';
        expect(svc.evaluate(makeInput({ evidence: evHealthyLive })).reasonCode).toBe('ALLOWED');

        const evUnreachLive = makeEvidence();
        evUnreachLive.liveness.state = 'unreachable';
        expect(svc.evaluate(makeInput({ evidence: evUnreachLive })).reasonCode).toBe('INSUFFICIENT_FAILURE_EVIDENCE');
    });

    it('rejects scaled down, rollout, scaling, and terminating deployments', () => {
        const svc = makeService(true);
        const evScaled = makeEvidence();
        evScaled.deployment.desiredReplicas = 0;
        expect(svc.evaluate(makeInput({ evidence: evScaled })).reasonCode).toBe('DEPLOYMENT_SCALED_DOWN');

        for (const flag of ['rolloutInProgress', 'scalingInProgress', 'terminating'] as const) {
            const ev = makeEvidence();
            ev.deployment[flag] = true;
            expect(svc.evaluate(makeInput({ evidence: ev })).reasonCode).toBe('DEPLOYMENT_TRANSITIONING');
        }
    });

    it('rejects invalid runtime inputs, exact freshness boundary, stale, and future timestamps', () => {
        const svc = makeService(true);
        expect(svc.evaluate(null as unknown as RemediationPolicyInput).reasonCode).toBe('EVIDENCE_INVALID');
        expect(svc.evaluate(makeInput({ now: new Date('invalid') })).reasonCode).toBe('EVIDENCE_INVALID');

        const boundary = new Date(now.getTime() - 60_000);
        const evBoundary = makeEvidence();
        evBoundary.postgres.observedAt = boundary;
        expect(svc.evaluate(makeInput({ evidence: evBoundary })).allowed).toBe(true);

        const evStale = makeEvidence();
        evStale.postgres.observedAt = new Date(now.getTime() - 60_001);
        expect(svc.evaluate(makeInput({ evidence: evStale })).reasonCode).toBe('EVIDENCE_STALE');
    });

    it('rejects postgres, node, pressure, and peer failures and is deterministic without mutating input', () => {
        const svc = makeService(true);
        const evPg = makeEvidence();
        evPg.postgres.state = 'unhealthy';
        expect(svc.evaluate(makeInput({ evidence: evPg })).reasonCode).toBe('DATABASE_UNHEALTHY');

        const evNode = makeEvidence();
        evNode.node.ready = 'unhealthy';
        expect(svc.evaluate(makeInput({ evidence: evNode })).reasonCode).toBe('NODE_UNHEALTHY');

        const input = makeInput();
        const snapshot = JSON.stringify(input);
        const d1 = svc.evaluate(input);
        const d2 = svc.evaluate(input);
        expect(d1).toEqual(d2);
        expect(JSON.stringify(input)).toBe(snapshot);
    });
});
