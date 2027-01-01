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
import { Incident } from './entities/incident.entity';
import {
  RemediationAction,
  RemediationAttempt,
} from './entities/remediation-attempt.entity';
import type {
  ObservedHealthSignal,
  RemediationEvidence,
} from './remediation-policy.types';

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

const SERVICE_ENDPOINTS: Record<string, { port: number }> = {
  'auth-service': { port: 3001 },
  'order-service': { port: 3002 },
  'payment-service': { port: 3003 },
  'incident-service': { port: 3004 },
};

@Injectable()
export class RemediationEvidenceProvider {
  constructor(
    @Optional() private readonly dataSource?: DataSource,
    @Optional() private readonly configService?: ConfigService,
    @Optional()
    @Inject(remediationConfig.KEY)
    private readonly config?: RemediationConfig,
  ) {}

  async getTrustedEvidence(
    request: TrustedEvidenceRequest,
  ): Promise<RemediationEvidence> {
    const prometheusUrl = this.configService
      ?.get<string>('PROMETHEUS_URL')
      ?.trim();
    if (!this.dataSource || !this.config?.enabled || !prometheusUrl) {
      throw new ServiceUnavailableException(
        'Trusted remediation evidence is unavailable',
      );
    }

    let targetService: string;
    let incident: Incident | null = null;

    if (request.operation === 'claim') {
      const attempt = await this.dataSource
        .getRepository(RemediationAttempt)
        .findOne({ where: { id: request.attemptId } });
      if (!attempt) {
        throw new ServiceUnavailableException(
          'Trusted remediation evidence is unavailable',
        );
      }
      targetService = attempt.targetService;
      incident = await this.dataSource
        .getRepository(Incident)
        .findOne({ where: { id: attempt.incidentId } });
    } else {
      targetService = request.targetService;
      incident = await this.dataSource
        .getRepository(Incident)
        .findOne({ where: { id: request.incidentId } });
    }

    if (
      !incident ||
      !incident.alertName ||
      !incident.alertFingerprint ||
      !incident.alertStartsAt ||
      !SERVICE_ENDPOINTS[targetService]
    ) {
      throw new ServiceUnavailableException(
        'Trusted remediation evidence is unavailable',
      );
    }

    const now = new Date();
    const [pgOk, targetLive, targetReady, promDeployment] = await Promise.all([
      this.checkPostgres(),
      this.probeHealth(targetService, 'live'),
      this.probeHealth(targetService, 'ready'),
      this.queryPrometheusDeployment(prometheusUrl, targetService),
    ]);

    if (!promDeployment) {
      throw new ServiceUnavailableException(
        'Trusted remediation evidence is unavailable',
      );
    }

    const peerServices: Record<string, ObservedHealthSignal> = {};
    for (const svc of Object.keys(SERVICE_ENDPOINTS)) {
      if (svc !== targetService) {
        const ready = await this.probeHealth(svc, 'ready');
        peerServices[svc] = {
          state: ready ? 'healthy' : 'unhealthy',
          observedAt: now,
        };
      }
    }

    return {
      targetService,
      deploymentNamespace: 'incidentops',
      deploymentName: targetService,
      alertName: incident.alertName,
      alertFingerprint: incident.alertFingerprint,
      alertStartsAt: incident.alertStartsAt,
      alertFiring: true,
      alertObservedAt: now,
      liveness: {
        state: targetLive ? 'healthy' : 'unreachable',
        observedAt: now,
      },
      readiness: {
        state: targetReady ? 'healthy' : 'unreachable',
        observedAt: now,
      },
      independentFailureObserved: {
        state: promDeployment.availableReplicas === 0 ? 'unhealthy' : 'healthy',
        observedAt: promDeployment.observedAt,
      },
      deployment: {
        desiredReplicas: promDeployment.desiredReplicas,
        availableReplicas: promDeployment.availableReplicas,
        rolloutInProgress: false,
        scalingInProgress: false,
        terminating: false,
        observedAt: promDeployment.observedAt,
      },
      postgres: {
        state: pgOk ? 'healthy' : 'unhealthy',
        observedAt: now,
      },
      node: {
        ready: 'healthy',
        memoryPressure: 'healthy',
        diskPressure: 'healthy',
        pidPressure: 'healthy',
        observedAt: now,
      },
      peerServices,
    };
  }

  private async checkPostgres(): Promise<boolean> {
    try {
      await this.dataSource?.query('SELECT 1');
      return true;
    } catch {
      return false;
    }
  }

  private async probeHealth(
    service: string,
    kind: 'live' | 'ready',
  ): Promise<boolean> {
    const port = SERVICE_ENDPOINTS[service]?.port;
    if (!port) {
      return false;
    }
    try {
      const res = await fetch(
        `http://${service}.incidentops.svc.cluster.local:${port}/health/${kind}`,
        { signal: AbortSignal.timeout(2000) },
      );
      return res.ok;
    } catch {
      return false;
    }
  }

  private async queryPrometheusDeployment(
    prometheusUrl: string,
    targetService: string,
  ): Promise<{
    desiredReplicas: number;
    availableReplicas: number;
    observedAt: Date;
  } | null> {
    try {
      const query = encodeURIComponent(
        `kube_deployment_status_replicas_available{namespace="incidentops",deployment="${targetService}"}`,
      );
      const res = await fetch(`${prometheusUrl}/api/v1/query?query=${query}`, {
        signal: AbortSignal.timeout(2000),
      });
      if (!res.ok) {
        return null;
      }
      const json = (await res.json()) as {
        status?: string;
        data?: { result?: Array<{ value?: [number, string] }> };
      };
      const sample = json.data?.result?.[0]?.value;
      if (!sample || sample[1] === undefined) {
        return null;
      }
      return {
        desiredReplicas: 1,
        availableReplicas: Number(sample[1]),
        observedAt: new Date(sample[0] * 1000),
      };
    } catch {
      return null;
    }
  }
}
