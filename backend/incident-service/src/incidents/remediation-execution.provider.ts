import { createHash, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import https from 'node:https';
import {
  Inject,
  Injectable,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import {
  remediationConfig,
  type RemediationConfig,
} from '../config/remediation.config';
import {
  RemediationAttempt,
  RemediationStatus,
} from './entities/remediation-attempt.entity';
import { RemediationsService } from './remediations.service';
import type {
  RemediationOutcomeResult,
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

export interface K8sHttpResponse {
  status: number;
  body: string;
}

export type K8sHttpTransport = (options: {
  method: 'GET' | 'PATCH';
  path: string;
  token: string;
  ca: string;
  body?: string;
}) => Promise<K8sHttpResponse>;

const ALLOWED_TARGETS = new Set([
  'auth-service',
  'order-service',
  'payment-service',
]);

@Injectable()
export class RemediationExecutionProvider {
  constructor(
    @Optional() private readonly dataSource?: DataSource,
    @Optional() private readonly configService?: ConfigService,
    @Optional()
    @Inject(remediationConfig.KEY)
    private readonly config?: RemediationConfig,
    @Optional() private readonly remediationsService?: RemediationsService,
    @Optional() private readonly httpTransport?: K8sHttpTransport,
    @Optional()
    private readonly credentialsReader?: () => { token: string; ca: string },
  ) {}

  async verifyOutcome(
    _request: TrustedOutcomeVerificationRequest,
  ): Promise<void> {
    throw new ServiceUnavailableException(
      'Trusted execution outcome verification is unavailable',
    );
  }

  async executeDeploymentRestart(input: {
    attemptId: string;
    claimToken: string;
  }): Promise<RemediationOutcomeResult> {
    const execEnabled =
      this.configService?.get<string>(
        'KUBERNETES_REMEDIATION_EXECUTION_ENABLED',
      ) === 'true';
    if (
      !this.dataSource ||
      !this.remediationsService ||
      !this.config?.enabled ||
      !execEnabled
    ) {
      throw new ServiceUnavailableException(
        'Kubernetes remediation execution is disabled',
      );
    }

    const attempt = await this.dataSource
      .getRepository(RemediationAttempt)
      .createQueryBuilder('r')
      .addSelect('r.claimTokenHash')
      .where('r.id = :id', { id: input.attemptId })
      .getOne();

    if (
      !attempt ||
      attempt.status !== RemediationStatus.RUNNING ||
      !attempt.claimTokenHash ||
      attempt.restartRequestedAt !== null ||
      attempt.failureCode !== null ||
      attempt.failureReason !== null ||
      !ALLOWED_TARGETS.has(attempt.targetService) ||
      !attempt.leaseExpiresAt ||
      attempt.leaseExpiresAt.getTime() < Date.now()
    ) {
      throw new ServiceUnavailableException(
        'Remediation attempt is not eligible for execution',
      );
    }

    const incomingHash = createHash('sha256')
      .update(input.claimToken)
      .digest('hex');
    const expected = Buffer.from(attempt.claimTokenHash, 'hex');
    const actual = Buffer.from(incomingHash, 'hex');
    if (
      expected.length !== actual.length ||
      !timingSafeEqual(expected, actual)
    ) {
      throw new ServiceUnavailableException('Invalid claim token ownership');
    }

    const reserved = await this.dataSource
      .createQueryBuilder()
      .update(RemediationAttempt)
      .set({ failureReason: 'EXECUTION_RESERVED' })
      .where('id = :id', { id: input.attemptId })
      .andWhere('status = :status', { status: RemediationStatus.RUNNING })
      .andWhere('claim_token_hash = :hash', { hash: incomingHash })
      .andWhere('restart_requested_at IS NULL')
      .andWhere('failure_code IS NULL')
      .andWhere('failure_reason IS NULL')
      .andWhere('lease_expires_at IS NOT NULL')
      .andWhere('lease_expires_at > NOW()')
      .execute();

    if (!reserved.affected || reserved.affected !== 1) {
      throw new ServiceUnavailableException(
        'Remediation execution already reserved or completed',
      );
    }

    let token: string;
    let ca: string;
    try {
      const creds = this.credentialsReader
        ? this.credentialsReader()
        : {
            token: readFileSync(
              '/var/run/secrets/kubernetes.io/serviceaccount/token',
              'utf8',
            ).trim(),
            ca: readFileSync(
              '/var/run/secrets/kubernetes.io/serviceaccount/ca.crt',
              'utf8',
            ),
          };
      token = creds.token;
      ca = creds.ca;
    } catch {
      return this.remediationsService.reportFailed({
        attemptId: input.attemptId,
        claimToken: input.claimToken,
        failureCode: 'PRE_EXECUTION_VALIDATION_FAILED',
      });
    }
    const transport = this.httpTransport ?? defaultK8sTransport;
    const deploymentPath = `/apis/apps/v1/namespaces/incidentops/deployments/${attempt.targetService}`;

    let resourceVersion: string;
    try {
      const getRes = await transport({
        method: 'GET',
        path: deploymentPath,
        token,
        ca,
      });
      if (getRes.status === 403) {
        return this.remediationsService.reportFailed({
          attemptId: input.attemptId,
          claimToken: input.claimToken,
          failureCode: 'K8S_FORBIDDEN',
        });
      }
      if (getRes.status === 404) {
        return this.remediationsService.reportFailed({
          attemptId: input.attemptId,
          claimToken: input.claimToken,
          failureCode: 'K8S_NOT_FOUND',
        });
      }
      if (getRes.status < 200 || getRes.status >= 300) {
        return this.remediationsService.reportFailed({
          attemptId: input.attemptId,
          claimToken: input.claimToken,
          failureCode: 'PRE_EXECUTION_VALIDATION_FAILED',
        });
      }
      const parsed = JSON.parse(getRes.body) as {
        metadata?: { uid?: string; resourceVersion?: string };
      };
      if (!parsed.metadata?.uid || !parsed.metadata?.resourceVersion) {
        return this.remediationsService.reportFailed({
          attemptId: input.attemptId,
          claimToken: input.claimToken,
          failureCode: 'PRE_EXECUTION_VALIDATION_FAILED',
        });
      }
      resourceVersion = parsed.metadata.resourceVersion;
    } catch {
      return this.remediationsService.reportFailed({
        attemptId: input.attemptId,
        claimToken: input.claimToken,
        failureCode: 'PRE_EXECUTION_VALIDATION_FAILED',
      });
    }

    if (!attempt.leaseExpiresAt || attempt.leaseExpiresAt.getTime() < Date.now()) {
      return this.remediationsService.reportFailed({
        attemptId: input.attemptId,
        claimToken: input.claimToken,
        failureCode: 'PRE_EXECUTION_VALIDATION_FAILED',
      });
    }

    const patchBody = JSON.stringify({
      metadata: { resourceVersion },
      spec: {
        template: {
          metadata: {
            annotations: {
              'incidentops.io/restartedAt': new Date().toISOString(),
            },
          },
        },
      },
    });

    try {
      const patchRes = await transport({
        method: 'PATCH',
        path: deploymentPath,
        token,
        ca,
        body: patchBody,
      });

      if (patchRes.status >= 200 && patchRes.status < 300) {
        return this.remediationsService.reportAccepted({
          attemptId: input.attemptId,
          claimToken: input.claimToken,
        });
      }
      if (patchRes.status === 403) {
        return this.remediationsService.reportFailed({
          attemptId: input.attemptId,
          claimToken: input.claimToken,
          failureCode: 'K8S_FORBIDDEN',
        });
      }
      if (patchRes.status === 404) {
        return this.remediationsService.reportFailed({
          attemptId: input.attemptId,
          claimToken: input.claimToken,
          failureCode: 'K8S_NOT_FOUND',
        });
      }
      if (patchRes.status === 409) {
        return this.remediationsService.reportFailed({
          attemptId: input.attemptId,
          claimToken: input.claimToken,
          failureCode: 'K8S_CONFLICT_PRECONDITION',
        });
      }
      if (patchRes.status === 400 || patchRes.status === 422) {
        return this.remediationsService.reportFailed({
          attemptId: input.attemptId,
          claimToken: input.claimToken,
          failureCode: 'K8S_BAD_REQUEST',
        });
      }
      return this.remediationsService.reportAmbiguous({
        attemptId: input.attemptId,
        claimToken: input.claimToken,
        failureCode: 'K8S_UNKNOWN_OUTCOME',
      });
    } catch (err) {
      const isTimeout =
        err instanceof Error && err.message.toLowerCase().includes('timeout');
      return this.remediationsService.reportAmbiguous({
        attemptId: input.attemptId,
        claimToken: input.claimToken,
        failureCode: isTimeout ? 'K8S_REQUEST_TIMEOUT' : 'K8S_CONNECTION_ERROR',
      });
    }
  }
}

async function defaultK8sTransport(options: {
  method: 'GET' | 'PATCH';
  path: string;
  token: string;
  ca: string;
  body?: string;
}): Promise<K8sHttpResponse> {
  const host = process.env.KUBERNETES_SERVICE_HOST ?? 'kubernetes.default.svc';
  const port = Number(process.env.KUBERNETES_SERVICE_PORT ?? 443);

  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        hostname: host,
        port,
        path: options.path,
        method: options.method,
        ca: options.ca,
        rejectUnauthorized: true,
        timeout: 5000,
        headers: {
          Authorization: `Bearer ${options.token}`,
          Accept: 'application/json',
          ...(options.body
            ? {
                'Content-Type': 'application/strategic-merge-patch+json',
                'Content-Length': Buffer.byteLength(options.body),
              }
            : {}),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          resolve({
            status: res.statusCode ?? 0,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      },
    );
    req.on('timeout', () => {
      req.destroy(new Error('Kubernetes API request timeout'));
    });
    req.on('error', reject);
    if (options.body) {
      req.write(options.body);
    }
    req.end();
  });
}
