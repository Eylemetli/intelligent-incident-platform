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

export type RemediationClaimCode =
    | 'CLAIMED'
    | 'REMEDIATION_DISABLED'
    | 'INVALID_REQUEST'
    | 'ATTEMPT_NOT_FOUND'
    | 'INVALID_STATE'
    | 'POLICY_REJECTED'
    | 'CONCURRENCY_CONFLICT';

export type RemediationOutcomeCode =
    | 'PATCH_ACCEPTED'
    | 'DEFINITIVE_FAILURE_RECORDED'
    | 'AMBIGUOUS_OUTCOME_RECORDED'
    | 'IDEMPOTENT_REPLAY'
    | 'OUTCOME_CONFLICT'
    | 'INVALID_REQUEST'
    | 'ATTEMPT_NOT_FOUND'
    | 'INVALID_STATE'
    | 'INVALID_CLAIM_TOKEN'
    | 'LEASE_EXPIRED';

export const ALLOWED_DEFINITIVE_FAILURE_CODES = new Set([
    'PRE_EXECUTION_VALIDATION_FAILED',
    'K8S_FORBIDDEN',
    'K8S_NOT_FOUND',
    'K8S_CONFLICT_PRECONDITION',
    'K8S_BAD_REQUEST',
]);

export const ALLOWED_AMBIGUOUS_FAILURE_CODES = new Set([
    'K8S_REQUEST_TIMEOUT',
    'K8S_CONNECTION_ERROR',
    'K8S_UNKNOWN_OUTCOME',
]);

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
    leaseExpiresAt: Date | null;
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

export interface ClaimRemediationInput {
    attemptId: string;
    evidence: RemediationEvidence;
}

export type ClaimRemediationResult =
    | {
          claimed: true;
          code: 'CLAIMED';
          reason: string;
          attempt: SafeRemediationAttempt;
          claimToken: string;
      }
    | {
          claimed: false;
          code: Exclude<RemediationClaimCode, 'CLAIMED'>;
          reason: string;
          policyReasonCode?: RemediationPolicyReasonCode;
      };

export interface ReportAcceptedInput {
    attemptId: string;
    claimToken: string;
}

export interface ReportFailedInput {
    attemptId: string;
    claimToken: string;
    failureCode: string;
}

export interface ReportAmbiguousInput {
    attemptId: string;
    claimToken: string;
    failureCode: string;
}

export interface RemediationOutcomeResult {
    recorded: boolean;
    code: RemediationOutcomeCode;
    reason: string;
    attempt?: SafeRemediationAttempt;
}
