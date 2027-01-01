import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import type {
  ReportAmbiguousInput,
  ReportFailedInput,
} from './remediations.types';

export type TrustedOutcomeVerificationRequest =
  | {
      attemptId: string;
      outcome: 'accepted';
      claimToken: string;
    }
  | {
      attemptId: string;
      outcome: 'failed';
      failureCode: ReportFailedInput['failureCode'];
      claimToken: string;
    }
  | {
      attemptId: string;
      outcome: 'ambiguous';
      failureCode: ReportAmbiguousInput['failureCode'];
      claimToken: string;
    };

@Injectable()
export class RemediationExecutionProvider {
  async verifyOutcome(
    _request: TrustedOutcomeVerificationRequest,
  ): Promise<void> {
    throw new ServiceUnavailableException(
      'Trusted execution outcome verification is unavailable',
    );
  }
}
