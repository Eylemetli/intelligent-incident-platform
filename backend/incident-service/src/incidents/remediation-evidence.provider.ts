import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import type { RemediationAction } from './entities/remediation-attempt.entity';
import type { RemediationEvidence } from './remediation-policy.types';

export type TrustedEvidenceRequest =
  | {
      operation: 'authorize';
      incidentId: string;
      targetService: string;
      action: RemediationAction;
    }
  | {
      operation: 'claim';
      attemptId: string;
    };

@Injectable()
export class RemediationEvidenceProvider {
  async getTrustedEvidence(
    _request: TrustedEvidenceRequest,
  ): Promise<RemediationEvidence> {
    throw new ServiceUnavailableException(
      'Trusted remediation evidence is unavailable',
    );
  }
}
