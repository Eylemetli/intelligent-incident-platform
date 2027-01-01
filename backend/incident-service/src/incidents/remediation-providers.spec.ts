import { createHash } from 'node:crypto';
import { ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { DataSource } from 'typeorm';
import {
  IncidentSeverity,
  IncidentSource,
  IncidentStatus,
} from './entities/incident.entity';
import {
  RemediationAction,
  RemediationStatus,
} from './entities/remediation-attempt.entity';
import { RemediationEvidenceProvider } from './remediation-evidence.provider';
import { RemediationExecutionProvider } from './remediation-execution.provider';
import { RemediationPolicyService } from './remediation-policy.service';
import type { RemediationsService } from './remediations.service';

describe('RemediationEvidenceProvider & RemediationExecutionProvider', () => {
  const attemptId = '550e8400-e29b-41d4-a716-446655440001';
  const incidentId = '550e8400-e29b-41d4-a716-446655440002';

  it('RemediationEvidenceProvider fails closed when REMEDIATION_ENABLED is false', async () => {
    const provider = new RemediationEvidenceProvider(
      {} as DataSource,
      { get: () => 'http://prometheus:9090' } as unknown as ConfigService,
      {
        enabled: false,
        cooldownSeconds: 900,
        maxAttemptsPerIncident: 1,
        evidenceMaxAgeSeconds: 60,
        claimLeaseSeconds: 60,
        warnings: [],
      },
    );

    await expect(
      provider.getTrustedEvidence({
        operation: 'authorize',
        incidentId,
        targetService: 'order-service',
        action: RemediationAction.DEPLOYMENT_RESTART,
      }),
    ).rejects.toThrow(ServiceUnavailableException);
  });

  it('RemediationEvidenceProvider fails closed when PROMETHEUS_URL is missing', async () => {
    const provider = new RemediationEvidenceProvider(
      {} as DataSource,
      { get: () => undefined } as unknown as ConfigService,
      {
        enabled: true,
        cooldownSeconds: 900,
        maxAttemptsPerIncident: 1,
        evidenceMaxAgeSeconds: 60,
        claimLeaseSeconds: 60,
        warnings: [],
      },
    );

    await expect(
      provider.getTrustedEvidence({ operation: 'claim', attemptId }),
    ).rejects.toThrow(ServiceUnavailableException);
  });

  it('RemediationExecutionProvider.verifyOutcome remains fail-closed', async () => {
    const provider = new RemediationExecutionProvider();

    await expect(
      provider.verifyOutcome({
        attemptId,
        outcome: 'accepted',
        claimToken: 'a'.repeat(64),
      }),
    ).rejects.toThrow(ServiceUnavailableException);
  });

  it('RemediationExecutionProvider.executeDeploymentRestart records accepted on 200 PATCH', async () => {
    const token = 'b'.repeat(64);
    const hash = createHash('sha256').update(token).digest('hex');
    const getOne = jest.fn().mockResolvedValue({
      id: attemptId,
      targetService: 'order-service',
      status: RemediationStatus.RUNNING,
      claimTokenHash: hash,
      restartRequestedAt: null,
      failureCode: null,
      failureReason: null,
      leaseExpiresAt: new Date(Date.now() + 60_000),
    });
    const executeUpdate = jest.fn().mockResolvedValue({ affected: 1 });
    const chain: Record<string, unknown> = {
      execute: executeUpdate,
    };
    chain.andWhere = jest.fn().mockReturnValue(chain);
    const ds = {
      getRepository: () => ({
        createQueryBuilder: () => ({
          addSelect: () => ({ where: () => ({ getOne }) }),
        }),
      }),
      createQueryBuilder: () => ({
        update: () => ({
          set: () => ({
            where: () => chain,
          }),
        }),
      }),
    } as unknown as DataSource;
    const reportAccepted = jest
      .fn()
      .mockResolvedValue({ recorded: true, code: 'PATCH_ACCEPTED' });
    const remediationsService = {
      reportAccepted,
      reportFailed: jest.fn(),
      reportAmbiguous: jest.fn(),
    } as unknown as RemediationsService;

    const transport = jest
      .fn()
      .mockResolvedValueOnce({
        status: 200,
        body: JSON.stringify({
          metadata: { uid: 'uid-1', resourceVersion: '42' },
        }),
      })
      .mockResolvedValueOnce({ status: 200, body: '{}' });

    const provider = new RemediationExecutionProvider(
      ds,
      {
        get: (k: string) =>
          k === 'KUBERNETES_REMEDIATION_EXECUTION_ENABLED' ? 'true' : undefined,
      } as unknown as ConfigService,
      {
        enabled: true,
        cooldownSeconds: 900,
        maxAttemptsPerIncident: 1,
        evidenceMaxAgeSeconds: 60,
        claimLeaseSeconds: 60,
        warnings: [],
      },
      remediationsService,
      transport,
      () => ({ token: 'k8s-token', ca: 'k8s-ca' }),
    );

    const res = await provider.executeDeploymentRestart({
      attemptId,
      claimToken: token,
    });
    expect(res.recorded).toBe(true);
    expect(reportAccepted).toHaveBeenCalledWith({ attemptId, claimToken: token });
  });

  it('RemediationExecutionProvider.executeDeploymentRestart rejects replay after ambiguous outcome and expired leases', async () => {
    const token = 'b'.repeat(64);
    const hash = createHash('sha256').update(token).digest('hex');
    const transport = jest.fn();
    const makeProvider = (attempt: Record<string, unknown>) =>
      new RemediationExecutionProvider(
        {
          getRepository: () => ({
            createQueryBuilder: () => ({
              addSelect: () => ({
                where: () => ({ getOne: jest.fn().mockResolvedValue(attempt) }),
              }),
            }),
          }),
        } as unknown as DataSource,
        {
          get: (k: string) =>
            k === 'KUBERNETES_REMEDIATION_EXECUTION_ENABLED'
              ? 'true'
              : undefined,
        } as unknown as ConfigService,
        {
          enabled: true,
          cooldownSeconds: 900,
          maxAttemptsPerIncident: 1,
          evidenceMaxAgeSeconds: 60,
          claimLeaseSeconds: 60,
          warnings: [],
        },
        {
          reportAccepted: jest.fn(),
          reportFailed: jest.fn(),
          reportAmbiguous: jest.fn(),
        } as unknown as RemediationsService,
        transport,
        () => ({ token: 'k8s-token', ca: 'k8s-ca' }),
      );

    await expect(
      makeProvider({
        id: attemptId,
        targetService: 'order-service',
        status: RemediationStatus.RUNNING,
        claimTokenHash: hash,
        restartRequestedAt: null,
        failureCode: 'K8S_REQUEST_TIMEOUT',
        leaseExpiresAt: new Date(Date.now() + 60_000),
      }).executeDeploymentRestart({ attemptId, claimToken: token }),
    ).rejects.toThrow(ServiceUnavailableException);

    await expect(
      makeProvider({
        id: attemptId,
        targetService: 'order-service',
        status: RemediationStatus.RUNNING,
        claimTokenHash: hash,
        restartRequestedAt: null,
        failureCode: null,
        leaseExpiresAt: new Date(Date.now() - 1000),
      }).executeDeploymentRestart({ attemptId, claimToken: token }),
    ).rejects.toThrow(ServiceUnavailableException);

    expect(transport).not.toHaveBeenCalled();
  });

  it('RemediationExecutionProvider.executeDeploymentRestart allows only one PATCH under concurrent calls', async () => {
    const token = 'b'.repeat(64);
    const hash = createHash('sha256').update(token).digest('hex');
    let reserved = false;
    const executeUpdate = jest.fn().mockImplementation(async () => {
      if (reserved) {
        return { affected: 0 };
      }
      reserved = true;
      return { affected: 1 };
    });
    const chain2: Record<string, unknown> = {
      execute: executeUpdate,
    };
    chain2.andWhere = jest.fn().mockReturnValue(chain2);
    const ds = {
      getRepository: () => ({
        createQueryBuilder: () => ({
          addSelect: () => ({
            where: () => ({
              getOne: jest.fn().mockResolvedValue({
                id: attemptId,
                targetService: 'order-service',
                status: RemediationStatus.RUNNING,
                claimTokenHash: hash,
                restartRequestedAt: null,
                failureCode: null,
                failureReason: null,
                leaseExpiresAt: new Date(Date.now() + 60_000),
              }),
            }),
          }),
        }),
      }),
      createQueryBuilder: () => ({
        update: () => ({
          set: () => ({
            where: () => chain2,
          }),
        }),
      }),
    } as unknown as DataSource;

    const transport = jest
      .fn()
      .mockResolvedValueOnce({
        status: 200,
        body: JSON.stringify({
          metadata: { uid: 'uid-1', resourceVersion: '42' },
        }),
      })
      .mockResolvedValueOnce({ status: 200, body: '{}' });

    const provider = new RemediationExecutionProvider(
      ds,
      {
        get: (k: string) =>
          k === 'KUBERNETES_REMEDIATION_EXECUTION_ENABLED' ? 'true' : undefined,
      } as unknown as ConfigService,
      {
        enabled: true,
        cooldownSeconds: 900,
        maxAttemptsPerIncident: 1,
        evidenceMaxAgeSeconds: 60,
        claimLeaseSeconds: 60,
        warnings: [],
      },
      {
        reportAccepted: jest
          .fn()
          .mockResolvedValue({ recorded: true, code: 'PATCH_ACCEPTED' }),
        reportFailed: jest.fn(),
        reportAmbiguous: jest.fn(),
      } as unknown as RemediationsService,
      transport,
      () => ({ token: 'k8s-token', ca: 'k8s-ca' }),
    );

    const results = await Promise.allSettled([
      provider.executeDeploymentRestart({ attemptId, claimToken: token }),
      provider.executeDeploymentRestart({ attemptId, claimToken: token }),
    ]);

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
    expect(transport).toHaveBeenCalledTimes(2);
  });

  it('RemediationEvidenceProvider integrates with real RemediationPolicyService for a controlled failure', async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const incident = {
      id: incidentId,
      source: IncidentSource.MONITORING,
      status: IncidentStatus.OPEN,
      severity: IncidentSeverity.CRITICAL,
      sourceService: 'order-service',
      alertName: 'ServiceDown',
      alertFingerprint: 'fp-ctrl-1',
      alertStartsAt: new Date(Date.now() - 60_000),
    };
    const ds = {
      query: jest.fn().mockResolvedValue([{ '?column?': 1 }]),
      getRepository: () => ({
        findOne: jest.fn().mockResolvedValue(incident),
      }),
    } as unknown as DataSource;

    const fetchSpy = jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/v2/alerts')) {
          return new Response(
            JSON.stringify([
              {
                fingerprint: 'fp-ctrl-1',
                startsAt: incident.alertStartsAt.toISOString(),
                status: { state: 'active' },
                labels: {
                  alertname: 'ServiceDown',
                  source_service: 'order-service',
                },
              },
            ]),
            { status: 200 },
          );
        }
        if (url.startsWith('http://10.1.0.42:3002/health/live')) {
          return new Response('', { status: 200 });
        }
        if (url.startsWith('http://10.1.0.42:3002/health/ready')) {
          return new Response('', { status: 503 });
        }
        if (url.includes('/health/ready')) {
          return new Response('', { status: 200 });
        }
        if (url.includes('kube_pod_deletion_timestamp')) {
          return new Response(
            JSON.stringify({ status: 'success', data: { result: [] } }),
            { status: 200 },
          );
        }
        if (
          url.includes('MemoryPressure') ||
          url.includes('DiskPressure') ||
          url.includes('PIDPressure') ||
          url.includes('replicas_available')
        ) {
          return new Response(
            JSON.stringify({
              status: 'success',
              data: { result: [{ value: [nowSec, '0'] }] },
            }),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({
            status: 'success',
            data: { result: [{ value: [nowSec, '1'] }] },
          }),
          { status: 200 },
        );
      });

    const cfg = {
      enabled: true,
      cooldownSeconds: 900,
      maxAttemptsPerIncident: 1,
      evidenceMaxAgeSeconds: 60,
      claimLeaseSeconds: 60,
      warnings: [],
    };
    const provider = new RemediationEvidenceProvider(
      ds,
      { get: () => 'http://prometheus:9090' } as unknown as ConfigService,
      cfg,
    );
    jest
      .spyOn(
        provider as unknown as {
          resolveTargetPod: (
            svc: string,
          ) => Promise<{ podIp: string; nodeName: string } | null>;
        },
        'resolveTargetPod',
      )
      .mockResolvedValue({ podIp: '10.1.0.42', nodeName: 'docker-desktop' });
    const evidence = await provider.getTrustedEvidence({
      operation: 'authorize',
      incidentId,
      targetService: 'order-service',
      action: RemediationAction.DEPLOYMENT_RESTART,
    });

    const policy = new RemediationPolicyService(cfg);
    const decision = policy.evaluate({
      incident,
      targetService: 'order-service',
      action: RemediationAction.DEPLOYMENT_RESTART,
      evidence,
    });

    expect(decision.allowed).toBe(true);
    expect(decision.reasonCode).toBe('ALLOWED');

    const staleDecision = policy.evaluate({
      incident: {
        ...incident,
        alertStartsAt: new Date(incident.alertStartsAt.getTime() - 120_000),
      },
      targetService: 'order-service',
      action: RemediationAction.DEPLOYMENT_RESTART,
      evidence,
    });
    expect(staleDecision.allowed).toBe(false);
    fetchSpy.mockRestore();
  });
});
