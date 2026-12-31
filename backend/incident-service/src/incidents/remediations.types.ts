import type { RemediationAction, RemediationStatus } from './entities/remediation-attempt.entity';
import type { RemediationEvidence, RemediationPolicyReasonCode } from './remediation-policy.types';

export type RemediationAuthorizationCode =
    | 'AUTHORIZED'
    | 'IDEMPOTENT_REPLAY'
    | 'REMEDIATION_DISABLED'
    | 'INVALID_REQUEST'
    | 'INCIDENT_NOT_FOUND'
    | 'POLICY_REJECTED'
    | 'IDEMPOTENCY_CONFLICT'
    | 'ACTIVE_ATTEMPT_EXISTS'
    | 'COOLDOWN_ACTIVE'
    | 'MAX_ATTEMPTS_REACHED'
    | 'CONCURRENCY_CONFLICT';

export interface SafeRemediationAttempt {
    id: string;
    incidentId: string;
    targetService: string;
    action: RemediationAction;
    status: RemediationStatus;
    attemptNumber: number;
    failureCode: string | null;
    createdAt: Date;
    updatedAt: Date;
    startedAt: Date | null;
    completedAt: Date | null;
    restartRequestedAt: Date | null;
    verificationDeadlineAt: Date | null;
}

export interface AuthorizeRemediationInput {
    incidentId: string;
    targetService: string;
    action: RemediationAction;
    idempotencyKey: string;
    evidence: RemediationEvidence;
}

export interface RemediationAuthorizationResult {
    authorized: boolean;
    code: RemediationAuthorizationCode;
    reason: string;
    policyReasonCode?: RemediationPolicyReasonCode;
    attempt?: SafeRemediationAttempt;
}
