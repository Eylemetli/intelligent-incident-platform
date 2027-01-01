import { join } from 'node:path';
import { DataSource, EntityManager } from 'typeorm';
import type { RemediationConfig } from '../src/config/remediation.config';
import { NotificationDelivery } from '../src/notifications/entities/notification-delivery.entity';
import { Incident } from '../src/incidents/entities/incident.entity';
import { RemediationAttempt } from '../src/incidents/entities/remediation-attempt.entity';
import type {
  ObservedHealthSignal,
  RemediationEvidence,
} from '../src/incidents/remediation-policy.types';
import { RemediationPolicyService } from '../src/incidents/remediation-policy.service';
import { RemediationsService } from '../src/incidents/remediations.service';

const ALLOWED_TEST_HOST = '127.0.0.1';
const ALLOWED_TEST_USER = 'remediation_test';
const ALLOWED_TEST_DB_NAME = 'incident_remediation_test';
const ALL_APPLICATION_SERVICES = [
  'auth-service',
  'order-service',
  'payment-service',
  'incident-service',
] as const;

export interface RemediationPgTestConfig {
  host: string;
  port: number;
  username: string;
  password: string;
  database: string;
}

export function validateRemediationPgTestConfig(
  cfg: RemediationPgTestConfig,
): RemediationPgTestConfig {
  if (process.env.REMEDIATION_PG_TEST_ENABLED !== 'true') {
    throw new Error(
      'Real PostgreSQL concurrency tests require REMEDIATION_PG_TEST_ENABLED=true.',
    );
  }

  if (cfg.host !== ALLOWED_TEST_HOST) {
    throw new Error(
      `Refusing to connect: host must be '${ALLOWED_TEST_HOST}'.`,
    );
  }

  if (cfg.username !== ALLOWED_TEST_USER) {
    throw new Error(
      `Refusing to connect: username must be '${ALLOWED_TEST_USER}'.`,
    );
  }

  if (cfg.database !== ALLOWED_TEST_DB_NAME) {
    throw new Error(
      `Refusing to connect: database must be '${ALLOWED_TEST_DB_NAME}'.`,
    );
  }

  if (!cfg.password || cfg.password.trim().length === 0) {
    throw new Error('Missing required test database password.');
  }

  if (!Number.isInteger(cfg.port) || cfg.port <= 0 || cfg.port > 65535) {
    throw new Error('Invalid REMEDIATION_TEST_DB_PORT.');
  }

  return cfg;
}

export function loadRemediationPgTestConfig(): RemediationPgTestConfig {
  return validateRemediationPgTestConfig({
    host: process.env.REMEDIATION_TEST_DB_HOST?.trim() || ALLOWED_TEST_HOST,
    port: Number(process.env.REMEDIATION_TEST_DB_PORT ?? 5439),
    username: process.env.REMEDIATION_TEST_DB_USER?.trim() ?? '',
    password: process.env.REMEDIATION_TEST_DB_PASSWORD?.trim() ?? '',
    database: process.env.REMEDIATION_TEST_DB_NAME?.trim() ?? '',
  });
}

export function createRemediationPgTestDataSource(
  cfg: RemediationPgTestConfig = loadRemediationPgTestConfig(),
): DataSource {
  const validated = validateRemediationPgTestConfig(cfg);
  return new DataSource({
    type: 'postgres',
    host: validated.host,
    port: validated.port,
    username: validated.username,
    password: validated.password,
    database: validated.database,
    entities: [Incident, RemediationAttempt, NotificationDelivery],
    migrations: [join(__dirname, '../src/database/migrations/*.ts')],
    synchronize: false,
    connectTimeoutMS: 5000,
    extra: {
      max: 3,
      statement_timeout: 30000,
      lock_timeout: 3000,
    },
  });
}

export async function verifyTestDatabaseIdentity(
  executor: DataSource | EntityManager,
): Promise<void> {
  const rows: Array<{ db: string; usr: string; marker: string | null }> =
    await executor.query(
      "SELECT current_database() AS db, current_user AS usr, current_setting('incidentops.remediation_test_container', true) AS marker",
    );
  const row = rows[0];
  if (
    row?.db !== ALLOWED_TEST_DB_NAME ||
    row?.usr !== ALLOWED_TEST_USER ||
    row?.marker !== 'true'
  ) {
    throw new Error(
      `Test database identity check failed (db=${row?.db}, usr=${row?.usr}, marker=${row?.marker}).`,
    );
  }
}

export async function runTestMigrations(ds: DataSource): Promise<void> {
  await verifyTestDatabaseIdentity(ds);
  await ds.runMigrations();
}

export async function cleanupRemediationFixtures(ds: DataSource): Promise<void> {
  await ds.transaction(async (manager) => {
    await verifyTestDatabaseIdentity(manager);
    await manager
      .getRepository(NotificationDelivery)
      .createQueryBuilder()
      .delete()
      .execute();
    await manager
      .getRepository(RemediationAttempt)
      .createQueryBuilder()
      .delete()
      .execute();
    await manager
      .getRepository(Incident)
      .createQueryBuilder()
      .delete()
      .execute();
  });
}

export function createTestRemediationsService(
  ds: DataSource,
  overrides: Partial<RemediationConfig> = {},
): RemediationsService {
  const config: RemediationConfig = {
    enabled: true,
    cooldownSeconds: 900,
    maxAttemptsPerIncident: 1,
    evidenceMaxAgeSeconds: 60,
    claimLeaseSeconds: 60,
    warnings: [],
    ...overrides,
  };
  return new RemediationsService(
    ds,
    new RemediationPolicyService(config),
    config,
  );
}

export function createConcurrencyBarrier(
  parties: number,
  timeoutMs = 5000,
): () => Promise<void> {
  if (!Number.isInteger(parties) || parties < 1) {
    throw new Error('Barrier parties must be a positive integer.');
  }
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new Error('Barrier timeoutMs must be a positive number.');
  }

  let remaining = parties;
  let settled = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let release!: () => void;
  let fail!: (err: Error) => void;

  const gate = new Promise<void>((resolve, reject) => {
    release = resolve;
    fail = reject;
  });
  gate.catch(() => undefined);

  if (parties > 1) {
    timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        fail(
          new Error(
            `Concurrency barrier timed out after ${timeoutMs}ms with ${remaining} participant(s) missing.`,
          ),
        );
      }
    }, timeoutMs);
  }

  return async () => {
    if (settled) {
      return gate;
    }
    remaining -= 1;
    if (remaining <= 0) {
      settled = true;
      if (timer) {
        clearTimeout(timer);
      }
      release();
    }
    return gate;
  };
}

export function createSyntheticEvidence(
  overrides: Partial<RemediationEvidence> = {},
): RemediationEvidence {
  const now = new Date();
  const targetService = overrides.targetService ?? 'order-service';
  const peerServices: Record<string, ObservedHealthSignal> = {};
  for (const svc of ALL_APPLICATION_SERVICES) {
    if (svc !== targetService) {
      peerServices[svc] = { state: 'healthy', observedAt: now };
    }
  }

  return {
    targetService,
    deploymentNamespace: 'incidentops',
    deploymentName: targetService,
    alertName: 'ServiceDown',
    alertFingerprint: 'fp-test-1',
    alertStartsAt: new Date(now.getTime() - 60_000),
    alertFiring: true,
    alertObservedAt: now,
    liveness: { state: 'unhealthy', observedAt: now },
    readiness: { state: 'unhealthy', observedAt: now },
    independentFailureObserved: { state: 'unhealthy', observedAt: now },
    deployment: {
      desiredReplicas: 1,
      availableReplicas: 0,
      rolloutInProgress: false,
      scalingInProgress: false,
      terminating: false,
      observedAt: now,
    },
    postgres: { state: 'healthy', observedAt: now },
    node: {
      ready: 'healthy',
      memoryPressure: 'healthy',
      diskPressure: 'healthy',
      pidPressure: 'healthy',
      observedAt: now,
    },
    peerServices,
    ...overrides,
  };
}
