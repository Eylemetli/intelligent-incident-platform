import { Inject, Injectable } from '@nestjs/common';
import { remediationConfig, type RemediationConfig } from '../config/remediation.config';
import { IncidentSeverity, IncidentSource, IncidentStatus } from './entities/incident.entity';
import { RemediationAction } from './entities/remediation-attempt.entity';
import type {
    HealthSignalState,
    RemediationEvidence,
    RemediationPolicyDecision,
    RemediationPolicyInput,
    RemediationPolicyReasonCode,
} from './remediation-policy.types';

const ALLOWED_TARGETS = new Set(['auth-service', 'order-service', 'payment-service']);
const MONITORED_BACKEND_SERVICES = ['auth-service', 'order-service', 'payment-service', 'incident-service'];
const ALLOWED_ALERTS = new Set(['ServiceDown', 'DeploymentUnavailable']);
const VALID_HEALTH_STATES = new Set<HealthSignalState>(['healthy', 'unhealthy', 'unreachable', 'unknown']);

@Injectable()
export class RemediationPolicyService {
    constructor(
        @Inject(remediationConfig.KEY)
        private readonly config: RemediationConfig,
    ) {}

    evaluate(input: RemediationPolicyInput): RemediationPolicyDecision {
        const nowValid = input?.now === undefined || (input.now instanceof Date && !Number.isNaN(input.now.getTime()));
        const evaluatedAt = nowValid && input?.now !== undefined ? new Date(input.now.getTime()) : new Date();
        const reject = (reasonCode: RemediationPolicyReasonCode, reason: string): RemediationPolicyDecision => ({
            allowed: false,
            reasonCode,
            reason,
            evaluatedAt,
        });

        if (!nowValid || !input || typeof input !== 'object' || !input.incident || typeof input.incident !== 'object') {
            return reject('EVIDENCE_INVALID', 'Evaluation input or timestamp is invalid.');
        }

        if (!this.config.enabled) {
            return reject('REMEDIATION_DISABLED', 'Automated remediation is disabled.');
        }

        if (input.action !== RemediationAction.DEPLOYMENT_RESTART) {
            return reject('UNSUPPORTED_ACTION', 'Only deployment_restart action is supported.');
        }

        if (input.incident.source !== IncidentSource.MONITORING) {
            return reject('INVALID_INCIDENT_SOURCE', 'Only monitoring incidents are eligible.');
        }

        if (
            input.incident.status !== IncidentStatus.OPEN &&
            input.incident.status !== IncidentStatus.INVESTIGATING
        ) {
            return reject('INVALID_INCIDENT_STATUS', 'Incident must be open or investigating.');
        }

        if (
            input.incident.severity !== IncidentSeverity.HIGH &&
            input.incident.severity !== IncidentSeverity.CRITICAL
        ) {
            return reject('INSUFFICIENT_SEVERITY', 'Severity must be high or critical.');
        }

        if (!input.incident.alertName || !ALLOWED_ALERTS.has(input.incident.alertName)) {
            return reject('UNSUPPORTED_ALERT', 'Alert type is not eligible for automated restart.');
        }

        if (input.targetService !== input.incident.sourceService) {
            return reject('TARGET_MISMATCH', 'Target service does not match incident source service.');
        }

        if (!ALLOWED_TARGETS.has(input.targetService)) {
            return reject('TARGET_NOT_ALLOWED', 'Target service is not in the remediation allowlist.');
        }

        const ev = input.evidence;
        if (!ev) {
            return reject('EVIDENCE_MISSING', 'Failure evidence is required.');
        }

        if (!this.isEvidenceStructureValid(ev)) {
            return reject('EVIDENCE_INVALID', 'Failure evidence is malformed.');
        }

        if (
            ev.targetService !== input.targetService ||
            ev.deploymentNamespace !== 'incidentops' ||
            ev.deploymentName !== input.targetService ||
            ev.alertName !== input.incident.alertName ||
            !input.incident.alertFingerprint ||
            ev.alertFingerprint !== input.incident.alertFingerprint ||
            !(input.incident.alertStartsAt instanceof Date) ||
            Number.isNaN(input.incident.alertStartsAt.getTime()) ||
            !(ev.alertStartsAt instanceof Date) ||
            Number.isNaN(ev.alertStartsAt.getTime()) ||
            ev.alertStartsAt.getTime() !== input.incident.alertStartsAt.getTime()
        ) {
            return reject('TARGET_MISMATCH', 'Evidence identity does not match target or alert occurrence.');
        }

        const timestamps = [
            ev.alertObservedAt,
            ev.liveness.observedAt,
            ev.readiness.observedAt,
            ev.independentFailureObserved.observedAt,
            ev.deployment.observedAt,
            ev.postgres.observedAt,
            ev.node.observedAt,
            ...Object.values(ev.peerServices).map((p) => p?.observedAt),
        ];

        for (const ts of timestamps) {
            if (!(ts instanceof Date) || Number.isNaN(ts.getTime())) {
                return reject('EVIDENCE_INVALID', 'Observation timestamp is invalid.');
            }
            const ageMs = evaluatedAt.getTime() - ts.getTime();
            if (ageMs < 0) {
                return reject('EVIDENCE_INVALID', 'Observation timestamp cannot be in the future.');
            }
            if (ageMs > this.config.evidenceMaxAgeSeconds * 1000) {
                return reject('EVIDENCE_STALE', 'Failure evidence is stale.');
            }
        }

        if (!ev.alertFiring) {
            return reject('ALERT_NOT_FIRING', 'Alert is no longer firing.');
        }

        if (ev.deployment.desiredReplicas === 0) {
            return reject('DEPLOYMENT_SCALED_DOWN', 'Deployment is scaled to zero.');
        }

        if (
            ev.deployment.rolloutInProgress ||
            ev.deployment.scalingInProgress ||
            ev.deployment.terminating
        ) {
            return reject('DEPLOYMENT_TRANSITIONING', 'Deployment is currently transitioning.');
        }

        if (ev.postgres.state !== 'healthy') {
            return reject('DATABASE_UNHEALTHY', 'PostgreSQL dependency is not healthy.');
        }

        if (ev.node.ready !== 'healthy') {
            return reject('NODE_UNHEALTHY', 'Kubernetes node is not ready.');
        }

        if (
            ev.node.memoryPressure !== 'healthy' ||
            ev.node.diskPressure !== 'healthy' ||
            ev.node.pidPressure !== 'healthy'
        ) {
            return reject('NODE_PRESSURE', 'Kubernetes node is under resource pressure.');
        }

        const nonTargetServices = MONITORED_BACKEND_SERVICES.filter((svc) => svc !== input.targetService);
        for (const peer of nonTargetServices) {
            const obs = ev.peerServices[peer];
            if (!obs || obs.state !== 'healthy') {
                return reject('SHARED_FAILURE_SUSPECTED', 'Peer backend service health is not confirmed healthy.');
            }
        }

        if (ev.liveness.state === 'unhealthy' && ev.readiness.state === 'healthy') {
            return reject('EVIDENCE_CONTRADICTORY', 'Liveness cannot be unhealthy while readiness is healthy.');
        }

        if (
            ev.liveness.state === 'healthy' &&
            ev.readiness.state === 'healthy' &&
            ev.deployment.availableReplicas > 0
        ) {
            return reject('EVIDENCE_CONTRADICTORY', 'Target service appears healthy.');
        }

        const livenessKnown =
            ev.liveness.state === 'unhealthy' || ev.liveness.state === 'healthy';
        if (
            !livenessKnown ||
            ev.readiness.state !== 'unhealthy' ||
            ev.independentFailureObserved.state !== 'unhealthy' ||
            ev.deployment.availableReplicas !== 0
        ) {
            return reject(
                'INSUFFICIENT_FAILURE_EVIDENCE',
                'Confirmed application readiness failure, independent failure evidence, and zero available replicas are required.',
            );
        }

        return {
            allowed: true,
            reasonCode: 'ALLOWED',
            reason: 'Policy evaluation passed.',
            evaluatedAt,
        };
    }

    private isEvidenceStructureValid(ev: RemediationEvidence): boolean {
        return (
            typeof ev === 'object' &&
            typeof ev.targetService === 'string' &&
            typeof ev.deploymentNamespace === 'string' &&
            typeof ev.deploymentName === 'string' &&
            typeof ev.alertName === 'string' &&
            typeof ev.alertFingerprint === 'string' &&
            ev.alertFingerprint.length > 0 &&
            typeof ev.alertFiring === 'boolean' &&
            ev.liveness != null &&
            VALID_HEALTH_STATES.has(ev.liveness.state) &&
            ev.readiness != null &&
            VALID_HEALTH_STATES.has(ev.readiness.state) &&
            ev.independentFailureObserved != null &&
            VALID_HEALTH_STATES.has(ev.independentFailureObserved.state) &&
            ev.deployment != null &&
            Number.isSafeInteger(ev.deployment.desiredReplicas) &&
            ev.deployment.desiredReplicas >= 0 &&
            Number.isSafeInteger(ev.deployment.availableReplicas) &&
            ev.deployment.availableReplicas >= 0 &&
            typeof ev.deployment.rolloutInProgress === 'boolean' &&
            typeof ev.deployment.scalingInProgress === 'boolean' &&
            typeof ev.deployment.terminating === 'boolean' &&
            ev.postgres != null &&
            VALID_HEALTH_STATES.has(ev.postgres.state) &&
            ev.node != null &&
            VALID_HEALTH_STATES.has(ev.node.ready) &&
            VALID_HEALTH_STATES.has(ev.node.memoryPressure) &&
            VALID_HEALTH_STATES.has(ev.node.diskPressure) &&
            VALID_HEALTH_STATES.has(ev.node.pidPressure) &&
            ev.peerServices != null &&
            typeof ev.peerServices === 'object' &&
            Object.values(ev.peerServices).every((p) => p != null && VALID_HEALTH_STATES.has(p.state))
        );
    }
}
