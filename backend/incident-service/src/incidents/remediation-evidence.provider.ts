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
  HealthSignalState,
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

interface PromSample {
  value: number;
  observedAt: Date;
}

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
    const [
      pgOk,
      targetLive,
      targetReady,
      alertSample,
      desiredSample,
      availableSample,
      updatedSample,
      replicasSample,
      terminatingSample,
      nodeReadySample,
      memPressureSample,
      diskPressureSample,
      pidPressureSample,
    ] = await Promise.all([
      this.checkPostgres(),
      this.probeHealth(targetService, 'live'),
      this.probeHealth(targetService, 'ready'),
      this.queryProm(
        prometheusUrl,
        `ALERTS{alertname="${incident.alertName}",alertstate="firing",source_service="${targetService}"}`,
      ),
      this.queryProm(
        prometheusUrl,
        `kube_deployment_spec_replicas{namespace="incidentops",deployment="${targetService}"}`,
      ),
      this.queryProm(
        prometheusUrl,
        `kube_deployment_status_replicas_available{namespace="incidentops",deployment="${targetService}"}`,
      ),
      this.queryProm(
        prometheusUrl,
        `kube_deployment_status_replicas_updated{namespace="incidentops",deployment="${targetService}"}`,
      ),
      this.queryProm(
        prometheusUrl,
        `kube_deployment_status_replicas{namespace="incidentops",deployment="${targetService}"}`,
      ),
      this.queryProm(
        prometheusUrl,
        `kube_pod_deletion_timestamp{namespace="incidentops",pod=~"${targetService}-.*"}`,
      ),
      this.queryProm(
        prometheusUrl,
        'kube_node_status_condition{condition="Ready",status="true"}',
      ),
      this.queryProm(
        prometheusUrl,
        'kube_node_status_condition{condition="MemoryPressure",status="true"}',
      ),
      this.queryProm(
        prometheusUrl,
        'kube_node_status_condition{condition="DiskPressure",status="true"}',
      ),
      this.queryProm(
        prometheusUrl,
        'kube_node_status_condition{condition="PIDPressure",status="true"}',
      ),
    ]);

    if (
      !alertSample ||
      !desiredSample ||
      !availableSample ||
      !nodeReadySample ||
      !memPressureSample ||
      !diskPressureSample ||
      !pidPressureSample
    ) {
      throw new ServiceUnavailableException(
        'Trusted remediation evidence is unavailable',
      );
    }

    const peerServices: Record<string, ObservedHealthSignal> = {};
    for (const svc of Object.keys(SERVICE_ENDPOINTS)) {
      if (svc !== targetService) {
        const state = await this.probeHealth(svc, 'ready');
        peerServices[svc] = { state, observedAt: now };
      }
    }

    const desiredReplicas = desiredSample.value;
    const availableReplicas = availableSample.value;
    const updatedReplicas = updatedSample?.value ?? desiredReplicas;
    const currentReplicas = replicasSample?.value ?? desiredReplicas;

    return {
      targetService,
      deploymentNamespace: 'incidentops',
      deploymentName: targetService,
      alertName: incident.alertName,
      alertFingerprint: incident.alertFingerprint,
      alertStartsAt: incident.alertStartsAt,
      alertFiring: alertSample.value === 1,
      alertObservedAt: alertSample.observedAt,
      liveness: { state: targetLive, observedAt: now },
      readiness: { state: targetReady, observedAt: now },
      independentFailureObserved: {
        state: availableReplicas === 0 ? 'unhealthy' : 'healthy',
        observedAt: availableSample.observedAt,
      },
      deployment: {
        desiredReplicas,
        availableReplicas,
        rolloutInProgress: updatedReplicas < desiredReplicas,
        scalingInProgress: currentReplicas !== desiredReplicas,
        terminating: terminatingSample !== null,
        observedAt: availableSample.observedAt,
      },
      postgres: {
        state: pgOk ? 'healthy' : 'unhealthy',
        observedAt: now,
      },
      node: {
        ready: nodeReadySample.value === 1 ? 'healthy' : 'unhealthy',
        memoryPressure: memPressureSample.value === 0 ? 'healthy' : 'unhealthy',
        diskPressure: diskPressureSample.value === 0 ? 'healthy' : 'unhealthy',
        pidPressure: pidPressureSample.value === 0 ? 'healthy' : 'unhealthy',
        observedAt: nodeReadySample.observedAt,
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
  ): Promise<HealthSignalState> {
    const port = SERVICE_ENDPOINTS[service]?.port;
    if (!port) {
      return 'unknown';
    }
    try {
      const res = await fetch(
        `http://${service}.incidentops.svc.cluster.local:${port}/health/${kind}`,
        { signal: AbortSignal.timeout(2000) },
      );
      if (res.ok) {
        return 'healthy';
      }
      if (res.status >= 500 && res.status < 600) {
        return 'unhealthy';
      }
      return 'unknown';
    } catch {
      return 'unreachable';
    }
  }

  private async queryProm(
    prometheusUrl: string,
    promql: string,
  ): Promise<PromSample | null> {
    try {
      const res = await fetch(
        `${prometheusUrl}/api/v1/query?query=${encodeURIComponent(promql)}`,
        { signal: AbortSignal.timeout(2000) },
      );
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
      const value = Number(sample[1]);
      if (!Number.isFinite(value)) {
        return null;
      }
      return {
        value,
        observedAt: new Date(sample[0] * 1000),
      };
    } catch {
      return null;
    }
  }
}
