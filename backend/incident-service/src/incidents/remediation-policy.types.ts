import { IncidentSeverity, IncidentSource, IncidentStatus } from './entities/incident.entity';
import { RemediationAction } from './entities/remediation-attempt.entity';

export type HealthSignalState = 'healthy' | 'unhealthy' | 'unreachable' | 'unknown';

export interface ObservedHealthSignal {
    state: HealthSignalState;
    observedAt: Date;
}

export interface DeploymentStateObservation {
    desiredReplicas: number;
    availableReplicas: number;
    rolloutInProgress: boolean;
    scalingInProgress: boolean;
    terminating: boolean;
    observedAt: Date;
}

export interface NodeHealthObservation {
    ready: HealthSignalState;
    memoryPressure: HealthSignalState;
    diskPressure: HealthSignalState;
    pidPressure: HealthSignalState;
    observedAt: Date;
}

export type RemediationPolicyReasonCode =
    | 'ALLOWED'
    | 'REMEDIATION_DISABLED'
    | 'INVALID_INCIDENT_SOURCE'
    | 'INVALID_INCIDENT_STATUS'
    | 'INSUFFICIENT_SEVERITY'
    | 'UNSUPPORTED_ALERT'
    | 'TARGET_MISMATCH'
    | 'TARGET_NOT_ALLOWED'
    | 'UNSUPPORTED_ACTION'
    | 'ALERT_NOT_FIRING'
    | 'EVIDENCE_MISSING'
    | 'EVIDENCE_STALE'
    | 'EVIDENCE_INVALID'
    | 'EVIDENCE_CONTRADICTORY'
    | 'INSUFFICIENT_FAILURE_EVIDENCE'
    | 'DEPLOYMENT_SCALED_DOWN'
    | 'DEPLOYMENT_TRANSITIONING'
    | 'DATABASE_UNHEALTHY'
    | 'NODE_UNHEALTHY'
    | 'NODE_PRESSURE'
    | 'SHARED_FAILURE_SUSPECTED';

export interface RemediationEvidence {
    targetService: string;
    deploymentNamespace: string;
    deploymentName: string;
    alertName: string;
    alertFingerprint: string;
    alertStartsAt: Date;
    alertFiring: boolean;
    alertObservedAt: Date;
    liveness: ObservedHealthSignal;
    readiness: ObservedHealthSignal;
    independentFailureObserved: ObservedHealthSignal;
    deployment: DeploymentStateObservation;
    postgres: ObservedHealthSignal;
    node: NodeHealthObservation;
    peerServices: Record<string, ObservedHealthSignal>;
}

export interface RemediationPolicyInput {
    incident: {
        source: IncidentSource;
        status: IncidentStatus;
        severity: IncidentSeverity;
        sourceService: string;
        alertName: string | null;
        alertFingerprint?: string | null;
        alertStartsAt?: Date | null;
    };
    targetService: string;
    action: RemediationAction;
    evidence?: RemediationEvidence | null;
    now?: Date;
}

export interface RemediationPolicyDecision {
    allowed: boolean;
    reasonCode: RemediationPolicyReasonCode;
    reason: string;
    evaluatedAt: Date;
}
