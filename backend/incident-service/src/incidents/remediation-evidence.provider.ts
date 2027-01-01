import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import type { RemediationEvidence } from './remediation-policy.types';

@Injectable()
export class RemediationEvidenceProvider {
  async getTrustedEvidence(): Promise<RemediationEvidence> {
    throw new ServiceUnavailableException(
      'Trusted remediation evidence is unavailable',
    );
  }
}
