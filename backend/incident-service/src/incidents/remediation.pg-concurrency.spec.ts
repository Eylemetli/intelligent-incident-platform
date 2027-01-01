import { createHash } from 'node:crypto';
import type { DataSource } from 'typeorm';
import {
  cleanupRemediationFixtures,
  createConcurrencyBarrier,
  createRemediationPgTestDataSource,
  createSyntheticEvidence,
  createTestRemediationsService,
  runTestMigrations,
  verifyTestDatabaseIdentity,
} from '../../test/remediation-pg-test.harness';
import {
  Incident,
  IncidentSeverity,
  IncidentSource,
  IncidentStatus,
} from './entities/incident.entity';
import {
  RemediationAction,
  RemediationAttempt,
  RemediationStatus,
} from './entities/remediation-attempt.entity';

jest.setTimeout(60_000);

describe('RemediationsService (Real PostgreSQL Concurrency)', () => {
  let ds1: DataSource;
  let ds2: DataSource;

  beforeAll(async () => {
    ds1 = createRemediationPgTestDataSource();
    ds2 = createRemediationPgTestDataSource();
    try {
      await ds1.initialize();
      await ds2.initialize();
      await verifyTestDatabaseIdentity(ds1);
      await verifyTestDatabaseIdentity(ds2);
      await runTestMigrations(ds1);
    } catch (err) {
      if (ds1?.isInitialized) {
        await ds1.destroy();
      }
      if (ds2?.isInitialized) {
        await ds2.destroy();
      }
      throw err;
    }
  });

  beforeEach(async () => {
    await cleanupRemediationFixtures(ds1);
  });

  afterAll(async () => {
    try {
      if (ds1?.isInitialized) {
        await cleanupRemediationFixtures(ds1);
      }
    } finally {
      if (ds1?.isInitialized) {
        await ds1.destroy();
      }
      if (ds2?.isInitialized) {
        await ds2.destroy();
      }
    }
  });

  async function seedIncident(
    overrides: Partial<Incident> = {},
  ): Promise<Incident> {
    const repo = ds1.getRepository(Incident);
    const incident = repo.create({
      title: 'Order Service Down',
      description: 'ServiceDown alert firing',
      source: IncidentSource.MONITORING,
      status: IncidentStatus.OPEN,
      severity: IncidentSeverity.CRITICAL,
      sourceService: 'order-service',
      alertName: 'ServiceDown',
      alertFingerprint: 'fp-test-1',
      alertStartsAt: new Date(Date.now() - 60_000),
      ...overrides,
    });
    return repo.save(incident);
  }

  describe('Schema & Migration Verification', () => {
    it('verifies migrations, tables, ownership columns, and active-target partial unique index', async () => {
      const tables: Array<{ tablename: string }> = await ds1.query(
        "SELECT tablename FROM pg_tables WHERE schemaname = 'public'",
      );
      const names = tables.map((t) => t.tablename);
      expect(names).toEqual(
        expect.arrayContaining([
          'incidents',
          'notification_deliveries',
          'remediation_attempts',
          'migrations',
        ]),
      );

      const cols: Array<{ column_name: string }> = await ds1.query(
        "SELECT column_name FROM information_schema.columns WHERE table_name = 'remediation_attempts'",
      );
      expect(cols.map((c) => c.column_name)).toEqual(
        expect.arrayContaining([
          'claim_token_hash',
          'lease_expires_at',
          'failure_code',
        ]),
      );

      const constraints: Array<{
        conname: string;
        contype: string;
        confdeltype: string;
      }> = await ds1.query(
        "SELECT conname, contype, confdeltype FROM pg_constraint WHERE conrelid = 'remediation_attempts'::regclass",
      );
      expect(constraints.some((c) => c.contype === 'c')).toBe(true);
      expect(constraints.some((c) => c.confdeltype === 'r')).toBe(true);

      const indexes: Array<{ indexname: string; indexdef: string }> =
        await ds1.query(
          "SELECT indexname, indexdef FROM pg_indexes WHERE tablename = 'remediation_attempts'",
        );
      const idemIdx = indexes.find(
        (i) => i.indexname === 'uq_remediation_attempts_idempotency_key',
      );
      expect(idemIdx?.indexdef).toContain('CREATE UNIQUE INDEX');
      expect(idemIdx?.indexdef).toContain('idempotency_key');
      const incAttemptIdx = indexes.find(
        (i) => i.indexname === 'uq_remediation_attempts_incident_attempt',
      );
      expect(incAttemptIdx?.indexdef).toContain('CREATE UNIQUE INDEX');
      expect(incAttemptIdx?.indexdef).toContain('incident_id');
      expect(incAttemptIdx?.indexdef).toContain('attempt_number');
      const activeIdx = indexes.find(
        (i) =>
          i.indexdef.includes('WHERE') &&
          i.indexdef.includes('target_service'),
      );
      expect(activeIdx?.indexdef).toContain('target_service');
      expect(activeIdx?.indexdef).toContain('pending');
      expect(activeIdx?.indexdef).toContain('running');
      expect(activeIdx?.indexdef).toContain('verification_pending');

      const migrations: Array<{ name: string }> = await ds1.query(
        'SELECT name FROM migrations ORDER BY id ASC',
      );
      expect(migrations.map((m) => m.name)).toEqual(
        expect.arrayContaining([
          'CreateRemediationAttempts1797300000000',
          'AddRemediationOwnershipFields1797400000000',
        ]),
      );
    });
  });

  describe('Authorization Concurrency', () => {
    it('handles concurrent authorize for same incident and same idempotencyKey', async () => {
      const incident = await seedIncident();
      const s1 = createTestRemediationsService(ds1);
      const s2 = createTestRemediationsService(ds2);
      const evidence = createSyntheticEvidence({
        alertStartsAt: incident.alertStartsAt!,
      });
      const barrier = createConcurrencyBarrier(2);

      const [r1, r2] = await Promise.all([
        (async () => {
          await barrier();
          return s1.authorize({
            incidentId: incident.id,
            targetService: 'order-service',
            action: RemediationAction.DEPLOYMENT_RESTART,
            idempotencyKey: 'idem-same-1',
            evidence,
          });
        })(),
        (async () => {
          await barrier();
          return s2.authorize({
            incidentId: incident.id,
            targetService: 'order-service',
            action: RemediationAction.DEPLOYMENT_RESTART,
            idempotencyKey: 'idem-same-1',
            evidence,
          });
        })(),
      ]);

      const codes = [r1.code, r2.code].sort();
      expect(codes).toEqual(['AUTHORIZED', 'IDEMPOTENT_REPLAY']);
      expect([r1.authorized, r2.authorized].sort()).toEqual([false, true]);

      const rows = await ds1.getRepository(RemediationAttempt).find();
      expect(rows).toHaveLength(1);
    });

    it('proves real advisory lock contention and handles concurrent authorize with different keys', async () => {
      const incident = await seedIncident();
      const s1 = createTestRemediationsService(ds1);
      const s2 = createTestRemediationsService(ds2);
      const evidence = createSyntheticEvidence({
        alertStartsAt: incident.alertStartsAt!,
      });

      const qr = ds1.createQueryRunner();
      await qr.connect();
      await qr.startTransaction();
      let p1: Promise<unknown> | undefined;
      let p2: Promise<unknown> | undefined;
      try {
        await qr.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
          'remediation:order-service',
        ]);
        p1 = s1.authorize({
          incidentId: incident.id,
          targetService: 'order-service',
          action: RemediationAction.DEPLOYMENT_RESTART,
          idempotencyKey: 'idem-diff-1',
          evidence,
        });
        p2 = s2.authorize({
          incidentId: incident.id,
          targetService: 'order-service',
          action: RemediationAction.DEPLOYMENT_RESTART,
          idempotencyKey: 'idem-diff-2',
          evidence,
        });

        let waitingCount = 0;
        const deadline = Date.now() + 3000;
        while (Date.now() < deadline) {
          const rows: Array<{ pid: number }> = await ds2.query(
            "SELECT l.pid FROM pg_locks l JOIN pg_stat_activity a ON a.pid = l.pid WHERE l.locktype = 'advisory' AND l.granted = false AND l.pid <> pg_backend_pid() AND l.objid = (hashtext($1) & x'ffffffff'::int) AND a.datname = current_database()",
            ['remediation:order-service'],
          );
          waitingCount = rows.length;
          if (waitingCount >= 1) {
            break;
          }
          await new Promise((r) => setTimeout(r, 20));
        }
        expect(waitingCount).toBeGreaterThanOrEqual(1);
        await qr.commitTransaction();

        const [r1, r2] = (await Promise.all([p1, p2])) as Array<{ code: string }>;
        expect([r1.code, r2.code].sort()).toEqual([
          'ACTIVE_ATTEMPT_EXISTS',
          'AUTHORIZED',
        ]);
        const persisted = await ds1.getRepository(RemediationAttempt).find();
        expect(persisted).toHaveLength(1);
      } finally {
        if (qr.isTransactionActive) {
          await qr.rollbackTransaction();
        }
        await Promise.allSettled([p1, p2].filter(Boolean));
        await qr.release();
      }
    });

    it('handles concurrent authorize for different incidents targeting the same service', async () => {
      const inc1 = await seedIncident({ alertFingerprint: 'fp-1' });
      const inc2 = await seedIncident({ alertFingerprint: 'fp-2' });
      const s1 = createTestRemediationsService(ds1);
      const s2 = createTestRemediationsService(ds2);
      const barrier = createConcurrencyBarrier(2);

      const [r1, r2] = await Promise.all([
        (async () => {
          await barrier();
          return s1.authorize({
            incidentId: inc1.id,
            targetService: 'order-service',
            action: RemediationAction.DEPLOYMENT_RESTART,
            idempotencyKey: 'idem-inc-1',
            evidence: createSyntheticEvidence({
              alertFingerprint: 'fp-1',
              alertStartsAt: inc1.alertStartsAt!,
            }),
          });
        })(),
        (async () => {
          await barrier();
          return s2.authorize({
            incidentId: inc2.id,
            targetService: 'order-service',
            action: RemediationAction.DEPLOYMENT_RESTART,
            idempotencyKey: 'idem-inc-2',
            evidence: createSyntheticEvidence({
              alertFingerprint: 'fp-2',
              alertStartsAt: inc2.alertStartsAt!,
            }),
          });
        })(),
      ]);

      expect([r1.code, r2.code].sort()).toEqual([
        'ACTIVE_ATTEMPT_EXISTS',
        'AUTHORIZED',
      ]);
    });

    it('allows concurrent authorize for different eligible target services without global lock', async () => {
      const inc1 = await seedIncident({
        sourceService: 'order-service',
        alertFingerprint: 'fp-order',
      });
      const inc2 = await seedIncident({
        sourceService: 'auth-service',
        alertFingerprint: 'fp-auth',
      });
      const s1 = createTestRemediationsService(ds1);
      const s2 = createTestRemediationsService(ds2);
      const qr = ds1.createQueryRunner();
      await qr.connect();
      await qr.startTransaction();
      let orderPromise: Promise<{ code: string }> | undefined;
      try {
        await qr.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
          'remediation:order-service',
        ]);
        orderPromise = s1.authorize({
          incidentId: inc1.id,
          targetService: 'order-service',
          action: RemediationAction.DEPLOYMENT_RESTART,
          idempotencyKey: 'idem-order',
          evidence: createSyntheticEvidence({
            targetService: 'order-service',
            alertFingerprint: 'fp-order',
            alertStartsAt: inc1.alertStartsAt!,
          }),
        });

        const authRes = await s2.authorize({
          incidentId: inc2.id,
          targetService: 'auth-service',
          action: RemediationAction.DEPLOYMENT_RESTART,
          idempotencyKey: 'idem-auth',
          evidence: createSyntheticEvidence({
            targetService: 'auth-service',
            alertFingerprint: 'fp-auth',
            alertStartsAt: inc2.alertStartsAt!,
          }),
        });
        expect(authRes.code).toBe('AUTHORIZED');

        await qr.commitTransaction();
        const orderRes = await orderPromise;
        expect(orderRes.code).toBe('AUTHORIZED');
        const rows = await ds1.getRepository(RemediationAttempt).find();
        expect(rows).toHaveLength(2);
      } finally {
        if (qr.isTransactionActive) {
          await qr.rollbackTransaction();
        }
        if (orderPromise) {
          await Promise.allSettled([orderPromise]);
        }
        await qr.release();
      }
    });

    it('rejects concurrent authorize with same idempotencyKey and different incident/target identity', async () => {
      const inc1 = await seedIncident({
        sourceService: 'order-service',
        alertFingerprint: 'fp-c1',
      });
      const inc2 = await seedIncident({
        sourceService: 'auth-service',
        alertFingerprint: 'fp-c2',
      });
      const s1 = createTestRemediationsService(ds1);
      const s2 = createTestRemediationsService(ds2);
      const barrier = createConcurrencyBarrier(2);

      const [r1, r2] = await Promise.all([
        (async () => {
          await barrier();
          return s1.authorize({
            incidentId: inc1.id,
            targetService: 'order-service',
            action: RemediationAction.DEPLOYMENT_RESTART,
            idempotencyKey: 'idem-shared-conflict',
            evidence: createSyntheticEvidence({
              targetService: 'order-service',
              alertFingerprint: 'fp-c1',
              alertStartsAt: inc1.alertStartsAt!,
            }),
          });
        })(),
        (async () => {
          await barrier();
          return s2.authorize({
            incidentId: inc2.id,
            targetService: 'auth-service',
            action: RemediationAction.DEPLOYMENT_RESTART,
            idempotencyKey: 'idem-shared-conflict',
            evidence: createSyntheticEvidence({
              targetService: 'auth-service',
              alertFingerprint: 'fp-c2',
              alertStartsAt: inc2.alertStartsAt!,
            }),
          });
        })(),
      ]);

      expect([r1.code, r2.code].sort()).toEqual([
        'AUTHORIZED',
        'IDEMPOTENCY_CONFLICT',
      ]);
    });
  });

  describe('Claim and Ownership Concurrency', () => {
    it('allows exactly one worker to claim a pending attempt and stores SHA-256 hash only', async () => {
      const incident = await seedIncident();
      const s1 = createTestRemediationsService(ds1);
      const s2 = createTestRemediationsService(ds2);
      const evidence = createSyntheticEvidence({
        alertStartsAt: incident.alertStartsAt!,
      });
      const auth = await s1.authorize({
        incidentId: incident.id,
        targetService: 'order-service',
        action: RemediationAction.DEPLOYMENT_RESTART,
        idempotencyKey: 'idem-claim-1',
        evidence,
      });
      const attemptId = auth.attempt!.id;

      const barrier = createConcurrencyBarrier(2);
      const [c1, c2] = await Promise.all([
        (async () => {
          await barrier();
          return s1.claim({ attemptId, evidence });
        })(),
        (async () => {
          await barrier();
          return s2.claim({ attemptId, evidence });
        })(),
      ]);

      const winners = [c1, c2].filter((c) => c.claimed);
      const losers = [c1, c2].filter((c) => !c.claimed);
      expect(winners).toHaveLength(1);
      expect(losers).toHaveLength(1);
      expect(losers[0].code).toBe('INVALID_STATE');

      const token = winners[0].claimToken!;
      expect(token).toMatch(/^[0-9a-f]{64}$/);
      const expectedHash = createHash('sha256').update(token).digest('hex');

      const persisted = await ds1
        .getRepository(RemediationAttempt)
        .createQueryBuilder('r')
        .addSelect('r.claimTokenHash')
        .where('r.id = :id', { id: attemptId })
        .getOneOrFail();
      expect(persisted.claimTokenHash).toBe(expectedHash);
      expect(persisted.claimTokenHash).not.toBe(token);
      expect(persisted.status).toBe(RemediationStatus.RUNNING);
    });

    it('rejects invalid ownership token and does not allow reclaim or conflicting auth on expired running lease', async () => {
      const incident = await seedIncident();
      const s1 = createTestRemediationsService(ds1);
      const evidence = createSyntheticEvidence({
        alertStartsAt: incident.alertStartsAt!,
      });
      const auth = await s1.authorize({
        incidentId: incident.id,
        targetService: 'order-service',
        action: RemediationAction.DEPLOYMENT_RESTART,
        idempotencyKey: 'idem-lease-1',
        evidence,
      });
      const attemptId = auth.attempt!.id;
      await s1.claim({ attemptId, evidence });

      const badOutcome = await s1.reportAccepted({
        attemptId,
        claimToken: 'f'.repeat(64),
      });
      expect(badOutcome.recorded).toBe(false);
      expect(badOutcome.code).toBe('INVALID_CLAIM_TOKEN');

      await ds1
        .getRepository(RemediationAttempt)
        .update(attemptId, { leaseExpiresAt: new Date(Date.now() - 10_000) });

      const reclaim = await s1.claim({ attemptId, evidence });
      expect(reclaim.claimed).toBe(false);
      expect(reclaim.code).toBe('INVALID_STATE');

      const inc2 = await seedIncident({ alertFingerprint: 'fp-lease-2' });
      const conflictAuth = await s1.authorize({
        incidentId: inc2.id,
        targetService: 'order-service',
        action: RemediationAction.DEPLOYMENT_RESTART,
        idempotencyKey: 'idem-lease-2',
        evidence: createSyntheticEvidence({
          alertFingerprint: 'fp-lease-2',
          alertStartsAt: inc2.alertStartsAt!,
        }),
      });
      expect(conflictAuth.authorized).toBe(false);
      expect(conflictAuth.code).toBe('ACTIVE_ATTEMPT_EXISTS');
    });
  });

  describe('Outcome Reporting Concurrency', () => {
    async function setupClaimedAttempt() {
      const incident = await seedIncident();
      const s1 = createTestRemediationsService(ds1);
      const evidence = createSyntheticEvidence({
        alertStartsAt: incident.alertStartsAt!,
      });
      const auth = await s1.authorize({
        incidentId: incident.id,
        targetService: 'order-service',
        action: RemediationAction.DEPLOYMENT_RESTART,
        idempotencyKey: `idem-out-${Math.random()}`,
        evidence,
      });
      const claim = await s1.claim({ attemptId: auth.attempt!.id, evidence });
      return { attemptId: auth.attempt!.id, claimToken: claim.claimToken! };
    }

    it('handles concurrent identical accepted reports idempotently', async () => {
      const { attemptId, claimToken } = await setupClaimedAttempt();
      const s1 = createTestRemediationsService(ds1);
      const s2 = createTestRemediationsService(ds2);
      const barrier = createConcurrencyBarrier(2);

      const [r1, r2] = await Promise.all([
        (async () => {
          await barrier();
          return s1.reportAccepted({ attemptId, claimToken });
        })(),
        (async () => {
          await barrier();
          return s2.reportAccepted({ attemptId, claimToken });
        })(),
      ]);

      expect([r1.code, r2.code].sort()).toEqual([
        'IDEMPOTENT_REPLAY',
        'PATCH_ACCEPTED',
      ]);
      expect(r1.attempt?.restartRequestedAt?.toISOString()).toBe(
        r2.attempt?.restartRequestedAt?.toISOString(),
      );
    });

    it('handles concurrent accepted and definitive failed reports safely', async () => {
      const { attemptId, claimToken } = await setupClaimedAttempt();
      const s1 = createTestRemediationsService(ds1);
      const s2 = createTestRemediationsService(ds2);
      const barrier = createConcurrencyBarrier(2);

      const [r1, r2] = await Promise.all([
        (async () => {
          await barrier();
          return s1.reportAccepted({ attemptId, claimToken });
        })(),
        (async () => {
          await barrier();
          return s2.reportFailed({
            attemptId,
            claimToken,
            failureCode: 'K8S_FORBIDDEN',
          });
        })(),
      ]);

      expect([r1.recorded, r2.recorded].sort()).toEqual([false, true]);
    });

    it('handles concurrent identical definitive failed reports idempotently', async () => {
      const { attemptId, claimToken } = await setupClaimedAttempt();
      const s1 = createTestRemediationsService(ds1);
      const s2 = createTestRemediationsService(ds2);
      const barrier = createConcurrencyBarrier(2);

      const [r1, r2] = await Promise.all([
        (async () => {
          await barrier();
          return s1.reportFailed({
            attemptId,
            claimToken,
            failureCode: 'K8S_FORBIDDEN',
          });
        })(),
        (async () => {
          await barrier();
          return s2.reportFailed({
            attemptId,
            claimToken,
            failureCode: 'K8S_FORBIDDEN',
          });
        })(),
      ]);

      expect([r1.code, r2.code].sort()).toEqual([
        'DEFINITIVE_FAILURE_RECORDED',
        'IDEMPOTENT_REPLAY',
      ]);
      expect(r1.attempt?.completedAt?.toISOString()).toBe(
        r2.attempt?.completedAt?.toISOString(),
      );
    });

    it('handles concurrent ambiguous reports, blocks failed, and allows accepted', async () => {
      const { attemptId, claimToken } = await setupClaimedAttempt();
      const s1 = createTestRemediationsService(ds1);
      const s2 = createTestRemediationsService(ds2);
      const barrier = createConcurrencyBarrier(2);

      const [a1, a2] = await Promise.all([
        (async () => {
          await barrier();
          return s1.reportAmbiguous({
            attemptId,
            claimToken,
            failureCode: 'K8S_REQUEST_TIMEOUT',
          });
        })(),
        (async () => {
          await barrier();
          return s2.reportAmbiguous({
            attemptId,
            claimToken,
            failureCode: 'K8S_REQUEST_TIMEOUT',
          });
        })(),
      ]);

      expect([a1.code, a2.code].sort()).toEqual([
        'AMBIGUOUS_OUTCOME_RECORDED',
        'IDEMPOTENT_REPLAY',
      ]);

      const failedAfter = await s1.reportFailed({
        attemptId,
        claimToken,
        failureCode: 'K8S_FORBIDDEN',
      });
      expect(failedAfter.recorded).toBe(false);
      expect(failedAfter.code).toBe('OUTCOME_CONFLICT');

      const acceptedAfter = await s1.reportAccepted({ attemptId, claimToken });
      expect(acceptedAfter.recorded).toBe(true);
      expect(acceptedAfter.code).toBe('PATCH_ACCEPTED');
      expect(acceptedAfter.attempt?.status).toBe(
        RemediationStatus.VERIFICATION_PENDING,
      );
    });
  });

  describe('Cooldown, Attempt Budget, and Rollback', () => {
    it('enforces cooldown and attempt budget under concurrency and increments attemptNumber', async () => {
      const inc = await seedIncident();
      const s1 = createTestRemediationsService(ds1, {
        cooldownSeconds: 900,
        maxAttemptsPerIncident: 2,
      });
      const evidence = createSyntheticEvidence({
        alertStartsAt: inc.alertStartsAt!,
      });

      const a1 = await s1.authorize({
        incidentId: inc.id,
        targetService: 'order-service',
        action: RemediationAction.DEPLOYMENT_RESTART,
        idempotencyKey: 'idem-cd-1',
        evidence,
      });
      const c1 = await s1.claim({ attemptId: a1.attempt!.id, evidence });
      await s1.reportFailed({
        attemptId: a1.attempt!.id,
        claimToken: c1.claimToken!,
        failureCode: 'K8S_FORBIDDEN',
      });

      const duringCooldown = await s1.authorize({
        incidentId: inc.id,
        targetService: 'order-service',
        action: RemediationAction.DEPLOYMENT_RESTART,
        idempotencyKey: 'idem-cd-2',
        evidence,
      });
      expect(duringCooldown.authorized).toBe(false);
      expect(duringCooldown.code).toBe('COOLDOWN_ACTIVE');

      const past = new Date(Date.now() - 1000 * 1000);
      await ds1.getRepository(RemediationAttempt).update(a1.attempt!.id, {
        startedAt: past,
        completedAt: past,
        createdAt: past,
        updatedAt: past,
      });

      const a2 = await s1.authorize({
        incidentId: inc.id,
        targetService: 'order-service',
        action: RemediationAction.DEPLOYMENT_RESTART,
        idempotencyKey: 'idem-cd-3',
        evidence,
      });
      expect(a2.code).toBe('AUTHORIZED');
      expect(a2.authorized).toBe(true);
      expect(a2.attempt?.attemptNumber).toBe(2);

      const c2 = await s1.claim({ attemptId: a2.attempt!.id, evidence });
      await s1.reportFailed({
        attemptId: a2.attempt!.id,
        claimToken: c2.claimToken!,
        failureCode: 'K8S_FORBIDDEN',
      });
      await ds1.getRepository(RemediationAttempt).update(a2.attempt!.id, {
        startedAt: past,
        completedAt: past,
        createdAt: past,
        updatedAt: past,
      });

      const budgetExhausted = await s1.authorize({
        incidentId: inc.id,
        targetService: 'order-service',
        action: RemediationAction.DEPLOYMENT_RESTART,
        idempotencyKey: 'idem-cd-4',
        evidence,
      });
      expect(budgetExhausted.authorized).toBe(false);
      expect(budgetExhausted.code).toBe('MAX_ATTEMPTS_REACHED');
    });

    it('enforces concurrent cooldown, concurrent final attempt, and concurrent exhausted budget via ds1 and ds2', async () => {
      const inc = await seedIncident();
      const s1 = createTestRemediationsService(ds1, {
        cooldownSeconds: 900,
        maxAttemptsPerIncident: 2,
      });
      const s2 = createTestRemediationsService(ds2, {
        cooldownSeconds: 900,
        maxAttemptsPerIncident: 2,
      });
      const evidence = createSyntheticEvidence({
        alertStartsAt: inc.alertStartsAt!,
      });

      const a1 = await s1.authorize({
        incidentId: inc.id,
        targetService: 'order-service',
        action: RemediationAction.DEPLOYMENT_RESTART,
        idempotencyKey: 'idem-conc-cd-1',
        evidence,
      });
      const c1 = await s1.claim({ attemptId: a1.attempt!.id, evidence });
      await s1.reportFailed({
        attemptId: a1.attempt!.id,
        claimToken: c1.claimToken!,
        failureCode: 'K8S_FORBIDDEN',
      });

      const cdBarrier = createConcurrencyBarrier(2);
      const [cd1, cd2] = await Promise.all([
        (async () => {
          await cdBarrier();
          return s1.authorize({
            incidentId: inc.id,
            targetService: 'order-service',
            action: RemediationAction.DEPLOYMENT_RESTART,
            idempotencyKey: 'idem-conc-cd-2a',
            evidence,
          });
        })(),
        (async () => {
          await cdBarrier();
          return s2.authorize({
            incidentId: inc.id,
            targetService: 'order-service',
            action: RemediationAction.DEPLOYMENT_RESTART,
            idempotencyKey: 'idem-conc-cd-2b',
            evidence,
          });
        })(),
      ]);
      expect(cd1.code).toBe('COOLDOWN_ACTIVE');
      expect(cd2.code).toBe('COOLDOWN_ACTIVE');

      const past = new Date(Date.now() - 1000 * 1000);
      await ds1.getRepository(RemediationAttempt).update(a1.attempt!.id, {
        startedAt: past,
        completedAt: past,
        createdAt: past,
        updatedAt: past,
      });

      const finalBarrier = createConcurrencyBarrier(2);
      const [f1, f2] = await Promise.all([
        (async () => {
          await finalBarrier();
          return s1.authorize({
            incidentId: inc.id,
            targetService: 'order-service',
            action: RemediationAction.DEPLOYMENT_RESTART,
            idempotencyKey: 'idem-conc-fin-a',
            evidence,
          });
        })(),
        (async () => {
          await finalBarrier();
          return s2.authorize({
            incidentId: inc.id,
            targetService: 'order-service',
            action: RemediationAction.DEPLOYMENT_RESTART,
            idempotencyKey: 'idem-conc-fin-b',
            evidence,
          });
        })(),
      ]);
      expect([f1.code, f2.code].sort()).toEqual([
        'ACTIVE_ATTEMPT_EXISTS',
        'AUTHORIZED',
      ]);
      const winner = f1.authorized ? f1.attempt! : f2.attempt!;
      const c2 = await s1.claim({ attemptId: winner.id, evidence });
      await s1.reportFailed({
        attemptId: winner.id,
        claimToken: c2.claimToken!,
        failureCode: 'K8S_FORBIDDEN',
      });
      await ds1.getRepository(RemediationAttempt).update(winner.id, {
        startedAt: past,
        completedAt: past,
        createdAt: past,
        updatedAt: past,
      });

      const exBarrier = createConcurrencyBarrier(2);
      const [e1, e2] = await Promise.all([
        (async () => {
          await exBarrier();
          return s1.authorize({
            incidentId: inc.id,
            targetService: 'order-service',
            action: RemediationAction.DEPLOYMENT_RESTART,
            idempotencyKey: 'idem-conc-ex-a',
            evidence,
          });
        })(),
        (async () => {
          await exBarrier();
          return s2.authorize({
            incidentId: inc.id,
            targetService: 'order-service',
            action: RemediationAction.DEPLOYMENT_RESTART,
            idempotencyKey: 'idem-conc-ex-b',
            evidence,
          });
        })(),
      ]);
      expect(e1.code).toBe('MAX_ATTEMPTS_REACHED');
      expect(e2.code).toBe('MAX_ATTEMPTS_REACHED');
      expect(await ds1.getRepository(RemediationAttempt).find()).toHaveLength(2);
    });

    it('releases locks after rollback on constraint error and allows subsequent valid authorize', async () => {
      const inc = await seedIncident();
      const qr = ds1.createQueryRunner();
      await qr.connect();
      await qr.startTransaction();
      try {
        await qr.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
          'remediation:order-service',
        ]);
        let caughtCode: string | undefined;
        try {
          await qr.query(
            "INSERT INTO remediation_attempts (incident_id, target_service, action, attempt_number, status, idempotency_key) VALUES ('00000000-0000-0000-0000-000000000000', 'order-service', 'deployment_restart', 1, 'pending', 'bad-fk')",
          );
        } catch (err) {
          caughtCode = (err as { code?: string }).code;
        }
        expect(caughtCode).toBe('23503');
        await qr.rollbackTransaction();
      } finally {
        if (qr.isTransactionActive) {
          await qr.rollbackTransaction();
        }
        await qr.release();
      }

      const s1 = createTestRemediationsService(ds1);
      const res = await s1.authorize({
        incidentId: inc.id,
        targetService: 'order-service',
        action: RemediationAction.DEPLOYMENT_RESTART,
        idempotencyKey: 'idem-after-rollback',
        evidence: createSyntheticEvidence({
          alertStartsAt: inc.alertStartsAt!,
        }),
      });
      expect(res.authorized).toBe(true);
      expect(res.code).toBe('AUTHORIZED');
    });

    it('getCandidates executes against real PostgreSQL without SQL/enum/column errors', async () => {
      const inc = await seedIncident();
      const s1 = createTestRemediationsService(ds1, { enabled: true });

      const candidates = await s1.getCandidates();
      expect(candidates).toEqual([
        {
          incidentId: inc.id,
          targetService: 'order-service',
          action: RemediationAction.DEPLOYMENT_RESTART,
          idempotencyKey: `rem:${inc.id}:1`,
        },
      ]);
    });
  });
});
