import { Injectable, ServiceUnavailableException } from '@nestjs/common';

@Injectable()
export class RemediationExecutionProvider {
  async verifyOutcome(): Promise<void> {
    throw new ServiceUnavailableException(
      'Trusted execution outcome verification is unavailable',
    );
  }
}
