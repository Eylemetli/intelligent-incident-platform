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
    const alertmanagerUrl =
      this.configService?.get<string>('ALERTMANAGER_URL')?.trim() ||
      'http://kube-prometheus-stack-alertmanager.monitoring.svc.cluster.local:9093';
    const activeAlert = await this.queryAlertmanager(
      alertmanagerUrl,
      incident.alertName,
      targetService,
    );
    if (!activeAlert) {
      throw new ServiceUnavailableException(
        'Trusted active alert evidence is unavailable',
      );
    }

    const targetPort = SERVICE_ENDPOINTS[targetService]?.port;
    const targetPod = await this.resolveTargetPod(targetService);
    if (!targetPod || !targetPort) {
      throw new ServiceUnavailableException(
        'Trusted remediation evidence is unavailable',
      );
    }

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
      this.probePodHealth(targetPod.podIp, targetPort, 'live'),
      this.probePodHealth(targetPod.podIp, targetPort, 'ready'),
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
        `kube_node_status_condition{node="${targetPod.nodeName}",condition="Ready",status="true"}`,
      ),
      this.queryProm(
        prometheusUrl,
        `kube_node_status_condition{node="${targetPod.nodeName}",condition="MemoryPressure",status="true"}`,
      ),
      this.queryProm(
        prometheusUrl,
        `kube_node_status_condition{node="${targetPod.nodeName}",condition="DiskPressure",status="true"}`,
      ),
      this.queryProm(
        prometheusUrl,
        `kube_node_status_condition{node="${targetPod.nodeName}",condition="PIDPressure",status="true"}`,
      ),
    ]);

    if (
      !alertSample ||
      !desiredSample ||
      !availableSample ||
      !updatedSample ||
      !replicasSample ||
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
    const updatedReplicas = updatedSample.value;
    const currentReplicas = replicasSample.value;

    return {
      targetService,
      deploymentNamespace: 'incidentops',
      deploymentName: targetService,
      alertName: activeAlert.alertName,
      alertFingerprint: activeAlert.fingerprint,
      alertStartsAt: activeAlert.startsAt,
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

  private async queryAlertmanager(
    alertmanagerUrl: string,
    alertName: string,
    targetService: string,
  ): Promise<{
    alertName: string;
    fingerprint: string;
    startsAt: Date;
  } | null> {
    try {
      const res = await fetch(`${alertmanagerUrl}/api/v2/alerts?active=true`, {
        signal: AbortSignal.timeout(2000),
      });
      if (!res.ok) {
        return null;
      }
      const alerts = (await res.json()) as Array<{
        fingerprint?: string;
        startsAt?: string;
        status?: { state?: string };
        labels?: {
          alertname?: string;
          source_service?: string;
          service?: string;
        };
      }>;
      const matching = alerts.filter(
        (a) =>
          a.status?.state === 'active' &&
          a.labels?.alertname === alertName &&
          (a.labels?.source_service ?? a.labels?.service) === targetService &&
          typeof a.fingerprint === 'string' &&
          typeof a.startsAt === 'string',
      );
      if (matching.length !== 1) {
        return null;
      }
      const startsAt = new Date(matching[0].startsAt!);
      if (Number.isNaN(startsAt.getTime())) {
        return null;
      }
      return {
        alertName,
        fingerprint: matching[0].fingerprint!,
        startsAt,
      };
    } catch {
      return null;
    }
  }

  private async resolveTargetPod(
    targetService: string,
  ): Promise<{ podIp: string; nodeName: string } | null> {
    try {
      const token = readFileSync(
        '/var/run/secrets/kubernetes.io/serviceaccount/token',
        'utf8',
      ).trim();
      const ca = readFileSync(
        '/var/run/secrets/kubernetes.io/serviceaccount/ca.crt',
        'utf8',
      );
      const host =
        process.env.KUBERNETES_SERVICE_HOST ?? 'kubernetes.default.svc';
      const port = Number(process.env.KUBERNETES_SERVICE_PORT ?? 443);
      const path = `/api/v1/namespaces/incidentops/pods?labelSelector=${encodeURIComponent(`app=${targetService}`)}`;

      const body = await new Promise<string>((resolve, reject) => {
        const req = https.request(
          {
            hostname: host,
            port,
            path,
            method: 'GET',
            ca,
            rejectUnauthorized: true,
            timeout: 2000,
            headers: {
              Authorization: `Bearer ${token}`,
              Accept: 'application/json',
            },
          },
          (res) => {
            const chunks: Buffer[] = [];
            res.on('data', (c: Buffer) => chunks.push(c));
            res.on('end', () => {
              if ((res.statusCode ?? 0) >= 200 && (res.statusCode ?? 0) < 300) {
                resolve(Buffer.concat(chunks).toString('utf8'));
              } else {
                reject(new Error('Failed to list target pods'));
              }
            });
          },
        );
        req.on('error', reject);
        req.end();
      });

      const parsed = JSON.parse(body) as {
        items?: Array<{
          metadata?: { deletionTimestamp?: string };
          status?: { podIP?: string };
          spec?: { nodeName?: string };
        }>;
      };
      const active = parsed.items?.find(
        (p) => !p.metadata?.deletionTimestamp && p.status?.podIP && p.spec?.nodeName,
      );
      if (!active?.status?.podIP || !active?.spec?.nodeName) {
        return null;
      }
      return { podIp: active.status.podIP, nodeName: active.spec.nodeName };
    } catch {
      return null;
    }
  }

  private async probePodHealth(
    podIp: string,
    port: number,
    kind: 'live' | 'ready',
  ): Promise<HealthSignalState> {
    try {
      const res = await fetch(`http://${podIp}:${port}/health/${kind}`, {
        signal: AbortSignal.timeout(2000),
      });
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
