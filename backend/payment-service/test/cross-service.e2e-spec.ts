import 'dotenv/config';
import { ChildProcess, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { Client } from 'pg';
import { DataSource } from 'typeorm';

const backendRoot = path.resolve(__dirname, '../..');

interface ServiceSpec {
  name: string;
  dir: string;
  port: number;
  dbName: string;
  env: Record<string, string>;
}

const waitForHttpOk = async (url: string, timeoutMs = 25_000): Promise<void> => {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry until ready
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Service at ${url} did not become ready within ${timeoutMs}ms`);
};

const runMigrationsOnTempDb = async (
  host: string,
  port: number,
  username: string,
  password: string | undefined,
  dbName: string,
  serviceDir: string,
) => {
  const extClient = new Client({
    host,
    port,
    user: username,
    password,
    database: dbName,
  });
  await extClient.connect();
  await extClient.query('CREATE EXTENSION IF NOT EXISTS "uuid-ossp"');
  await extClient.end();

  const ds = new DataSource({
    type: 'postgres',
    host,
    port,
    username,
    password,
    database: dbName,
    migrations: [path.join(serviceDir, 'dist/database/migrations/*.js')],
    synchronize: false,
  });
  await ds.initialize();
  await ds.runMigrations();
  await ds.destroy();
};

describe('Cross-Service End-to-End Integration (4 Live Services + Isolated PostgreSQL)', () => {
  const suffix = Date.now();
  const sharedJwtSecret = `cross-service-jwt-secret-${suffix}`;
  const internalKey = `cross-service-internal-key-${suffix}`;

  const host = process.env.DB_HOST ?? '127.0.0.1';
  const dbPort = Number(process.env.DB_PORT ?? 5432);
  const dbUser = process.env.DB_USERNAME ?? 'incident_user';
  const dbPassword = process.env.DB_PASSWORD;

  const services: ServiceSpec[] = [
    {
      name: 'auth-service',
      dir: path.join(backendRoot, 'auth-service'),
      port: 3111,
      dbName: `iip_cross_auth_${suffix}`,
      env: {
        PORT: '3111',
        JWT_SECRET: sharedJwtSecret,
        JWT_EXPIRES_IN_SECONDS: '900',
      },
    },
    {
      name: 'order-service',
      dir: path.join(backendRoot, 'order-service'),
      port: 3112,
      dbName: `iip_cross_order_${suffix}`,
      env: {
        PORT: '3112',
        JWT_SECRET: sharedJwtSecret,
        INTERNAL_SERVICE_KEY: internalKey,
      },
    },
    {
      name: 'incident-service',
      dir: path.join(backendRoot, 'incident-service'),
      port: 3114,
      dbName: `iip_cross_incident_${suffix}`,
      env: {
        PORT: '3114',
        JWT_SECRET: sharedJwtSecret,
        INTERNAL_SERVICE_KEY: internalKey,
      },
    },
    {
      name: 'payment-service',
      dir: path.join(backendRoot, 'payment-service'),
      port: 3113,
      dbName: `iip_cross_payment_${suffix}`,
      env: {
        PORT: '3113',
        JWT_SECRET: sharedJwtSecret,
        ORDER_SERVICE_URL: 'http://127.0.0.1:3112',
        INCIDENT_SERVICE_URL: 'http://127.0.0.1:3114',
        INTERNAL_SERVICE_KEY: internalKey,
      },
    },
  ];

  const children: ChildProcess[] = [];
  let adminClient: Client;

  beforeAll(async () => {
    for (const svc of services) {
      const mainJs = path.join(svc.dir, 'dist/main.js');
      if (!existsSync(mainJs)) {
        throw new Error(`Missing build output ${mainJs}. Run pnpm build first.`);
      }
    }

    adminClient = new Client({
      host,
      port: dbPort,
      user: dbUser,
      password: dbPassword,
      database: 'postgres',
    });
    await adminClient.connect();

    for (const svc of services) {
      await adminClient.query(`CREATE DATABASE "${svc.dbName}"`);
      await runMigrationsOnTempDb(
        host,
        dbPort,
        dbUser,
        dbPassword,
        svc.dbName,
        svc.dir,
      );
    }

    for (const svc of services) {
      const child = spawn(process.execPath, ['dist/main.js'], {
        cwd: svc.dir,
        env: {
          ...process.env,
          DB_HOST: host,
          DB_PORT: String(dbPort),
          DB_USERNAME: dbUser,
          DB_PASSWORD: dbPassword ?? '',
          DB_DATABASE: svc.dbName,
          ...svc.env,
        },
        stdio: 'ignore',
      });
      children.push(child);
    }

    await Promise.all(
      services.map((svc) =>
        waitForHttpOk(`http://127.0.0.1:${svc.port}/health/live`),
      ),
    );
  }, 60_000);

  afterAll(async () => {
    for (const child of children) {
      if (!child.killed) {
        child.kill('SIGTERM');
      }
    }
    await new Promise((r) => setTimeout(r, 500));

    if (adminClient) {
      for (const svc of services) {
        await adminClient.query(
          `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
          [svc.dbName],
        );
        await adminClient.query(`DROP DATABASE IF EXISTS "${svc.dbName}"`);
      }
      await adminClient.end();
    }
  }, 30_000);

  it('Auth -> Order -> Payment -> Outbox Worker -> Incident -> Notification Queue uçtan uca akışı doğrulamalı', async () => {
    const authUrl = 'http://127.0.0.1:3111';
    const orderUrl = 'http://127.0.0.1:3112';
    const paymentUrl = 'http://127.0.0.1:3113';
    const incidentUrl = 'http://127.0.0.1:3114';

    // 1. Auth Service: Register & role upgrade (admin) in isolated test DB -> Login
    const email = `cross.admin.${suffix}@example.com`;
    const password = 'StrongPassword123!';

    const regRes = await fetch(`${authUrl}/users/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Cross Admin', email, password }),
    });
    expect(regRes.status).toBe(201);

    const authDbClient = new Client({
      host,
      port: dbPort,
      user: dbUser,
      password: dbPassword,
      database: services[0].dbName,
    });
    await authDbClient.connect();
    await authDbClient.query(
      `UPDATE users SET role = 'admin' WHERE email = $1`,
      [email],
    );
    await authDbClient.end();

    const loginRes = await fetch(`${authUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    expect(loginRes.status).toBe(200);
    const { accessToken } = (await loginRes.json()) as { accessToken: string };
    expect(accessToken).toBeTruthy();

    // 2. Auth -> Order: Create & Confirm Order
    const createOrderRes = await fetch(`${orderUrl}/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ totalAmount: 500, currency: 'TRY' }),
    });
    expect(createOrderRes.status).toBe(201);
    const order = (await createOrderRes.json()) as { id: string; status: string };
    expect(order.status).toBe('pending');

    const confirmOrderRes = await fetch(`${orderUrl}/orders/${order.id}/confirm`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    expect(confirmOrderRes.status).toBe(200);
    const confirmedOrder = (await confirmOrderRes.json()) as { status: string };
    expect(confirmedOrder.status).toBe('confirmed');

    // 3. Order -> Payment: Create Payment (calls Order Service over HTTP)
    const createPaymentRes = await fetch(`${paymentUrl}/payments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        orderId: order.id,
        amount: 500,
        currency: 'TRY',
      }),
    });
    expect(createPaymentRes.status).toBe(201);
    const payment = (await createPaymentRes.json()) as { id: string; status: string };
    expect(payment.status).toBe('pending');

    // 4. Failed Payment -> Outbox -> Incident Service (cron worker runs every 10s)
    const failPaymentRes = await fetch(`${paymentUrl}/payments/${payment.id}/process`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        result: 'failed',
        failureReason: 'Cross-service simulated gateway failure',
      }),
    });
    expect(failPaymentRes.status).toBe(200);

    // Wait up to 20s for Payment OutboxWorker cron to deliver to Incident Service.
    let appIncident: { id: string; source: string; eventId: string } | undefined;
    const pollStart = Date.now();
    while (Date.now() - pollStart < 20_000) {
      const listRes = await fetch(`${incidentUrl}/incidents`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      expect(listRes.status).toBe(200);
      const list = (await listRes.json()) as Array<{
        id: string;
        source: string;
        eventId: string;
        description: string;
      }>;
      appIncident = list.find(
        (i) =>
          i.source === 'application' &&
          i.description.includes(payment.id),
      );
      if (appIncident) break;
      await new Promise((r) => setTimeout(r, 500));
    }
    expect(appIncident).toBeDefined();

    // Verify Payment DB outbox row marked SENT with consistent timestamptz duration (< 20s)
    const payDbClient = new Client({
      host,
      port: dbPort,
      user: dbUser,
      password: dbPassword,
      database: services[3].dbName,
    });
    await payDbClient.connect();
    const outboxCheck = await payDbClient.query(
      `SELECT event_type, status, EXTRACT(EPOCH FROM (sent_at - created_at)) AS diff_sec FROM outbox_events WHERE aggregate_id = $1`,
      [payment.id],
    );
    await payDbClient.end();
    expect(outboxCheck.rows).toHaveLength(2);
    const failedEventRow = outboxCheck.rows.find(
      (r: { event_type: string }) => r.event_type === 'payment.failed',
    );
    expect(failedEventRow).toBeDefined();
    expect(failedEventRow.status).toBe('sent');
    expect(Number(failedEventRow.diff_sec)).toBeGreaterThanOrEqual(0);
    expect(Number(failedEventRow.diff_sec)).toBeLessThan(20);

    // 5. Monitoring Alert -> Incident -> Notification Queue -> Claim -> Renew -> Sent / Failed -> Resolved
    const alertBase = {
      alertName: 'CrossServiceAlert',
      fingerprint: `fp-cross-${suffix}`,
      sourceService: 'payment-service',
      severity: 'high',
      title: 'Cross Service Alert',
      description: 'Simulated Prometheus alert',
      startsAt: '2026-12-10T15:00:00Z',
    };

    const firingRes = await fetch(`${incidentUrl}/incidents/alerts`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Service-Key': internalKey,
      },
      body: JSON.stringify({ ...alertBase, status: 'firing' }),
    });
    expect(firingRes.status).toBe(200);

    const claimRes = await fetch(`${incidentUrl}/notifications/internal/claim`, {
      method: 'POST',
      headers: { 'X-Service-Key': internalKey },
    });
    expect(claimRes.status).toBe(200);
    const claimed = (await claimRes.json()) as Array<{
      id: string;
      channel: string;
      lockId: string;
    }>;
    expect(claimed).toHaveLength(2);

    const emailDel = claimed.find((c) => c.channel === 'email')!;
    const telegramDel = claimed.find((c) => c.channel === 'telegram')!;

    expect(
      (
        await fetch(`${incidentUrl}/notifications/internal/${emailDel.id}/renew`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Service-Key': internalKey,
          },
          body: JSON.stringify({ lockId: emailDel.lockId }),
        })
      ).status,
    ).toBe(200);

    expect(
      (
        await fetch(`${incidentUrl}/notifications/internal/${emailDel.id}/sent`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'X-Service-Key': internalKey,
          },
          body: JSON.stringify({ lockId: emailDel.lockId }),
        })
      ).status,
    ).toBe(200);

    expect(
      (
        await fetch(`${incidentUrl}/notifications/internal/${telegramDel.id}/failed`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'X-Service-Key': internalKey,
          },
          body: JSON.stringify({
            lockId: telegramDel.lockId,
            errorMessage: 'Simulated Telegram failure',
          }),
        })
      ).status,
    ).toBe(200);

    const resolvedRes = await fetch(`${incidentUrl}/incidents/alerts`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Service-Key': internalKey,
      },
      body: JSON.stringify({
        ...alertBase,
        status: 'resolved',
        endsAt: '2026-12-10T15:10:00Z',
      }),
    });
    expect(resolvedRes.status).toBe(200);

    const claimAfterResolved = await fetch(
      `${incidentUrl}/notifications/internal/claim`,
      {
        method: 'POST',
        headers: { 'X-Service-Key': internalKey },
      },
    );
    expect(claimAfterResolved.status).toBe(200);
    const resolvedClaimed = (await claimAfterResolved.json()) as Array<{
      channel: string;
      eventType: string;
    }>;
    expect(resolvedClaimed).toHaveLength(1);
    expect(resolvedClaimed[0]).toEqual(
      expect.objectContaining({
        channel: 'email',
        eventType: 'resolved',
      }),
    );
  }, 45_000);

  it('gerçek servisler arasında kaynak sahipliğini korumalı', async () => {
    const authUrl = 'http://127.0.0.1:3111';
    const orderUrl = 'http://127.0.0.1:3112';
    const paymentUrl = 'http://127.0.0.1:3113';
    const incidentUrl = 'http://127.0.0.1:3114';

    const password = 'StrongPassword123!';

    const authDbClient = new Client({
      host,
      port: dbPort,
      user: dbUser,
      password: dbPassword,
      database: services[0].dbName,
    });

    const payDbClient = new Client({
      host,
      port: dbPort,
      user: dbUser,
      password: dbPassword,
      database: services[3].dbName,
    });

    try {
      await authDbClient.connect();
      await payDbClient.connect();

      // Gerçek Auth Service üzerinden test kullanıcısı oluştur.
      const createUser = async (
        name: string,
        role: 'admin' | 'manager' | 'developer',
      ) => {
        const email = `${name}.${suffix}@example.com`;

        const registerRes = await fetch(
          `${authUrl}/users/register`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              name,
              email,
              password,
            }),
          },
        );

        expect(registerRes.status).toBe(201);

        // Rol değişikliği yalnızca izole test DB'sinde yapılır.
        const updated = await authDbClient.query(
          'UPDATE users SET role = $1 WHERE email = $2 RETURNING id',
          [role, email],
        );

        expect(updated.rowCount).toBe(1);

        const loginRes = await fetch(
          `${authUrl}/auth/login`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              email,
              password,
            }),
          },
        );

        expect(loginRes.status).toBe(200);

        const login = await loginRes.json() as {
          accessToken: string;
        };

        expect(login.accessToken).toBeTruthy();

        return {
          id: updated.rows[0].id as string,
          token: login.accessToken,
          role,
        };
      };

      const owner = await createUser(
        'ownership-owner',
        'admin',
      );

      const otherUsers = [
        await createUser('ownership-admin', 'admin'),
        await createUser('ownership-manager', 'manager'),
        await createUser('ownership-developer', 'developer'),
      ];

      const headers = (token: string) => ({
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      });

      // Gerçek sipariş sahibi sipariş oluşturur.
      const orderRes = await fetch(`${orderUrl}/orders`, {
        method: 'POST',
        headers: headers(owner.token),
        body: JSON.stringify({
          totalAmount: 350,
          currency: 'TRY',
        }),
      });

      expect(orderRes.status).toBe(201);

      const order = await orderRes.json() as {
        id: string;
        userId: string;
      };

      expect(order.userId).toBe(owner.id);

      const confirmRes = await fetch(
        `${orderUrl}/orders/${order.id}/confirm`,
        {
          method: 'PATCH',
          headers: headers(owner.token),
        },
      );

      expect(confirmRes.status).toBe(200);

      const paymentBody = {
        orderId: order.id,
        amount: 350,
        currency: 'TRY',
      };

      // Henüz ödeme yokken başka kullanıcıların erişimini engelle.
      for (const other of otherUsers) {
        expect(other.id).not.toBe(owner.id);

        const orderDetail = await fetch(
          `${orderUrl}/orders/${order.id}`,
          {
            headers: headers(other.token),
          },
        );

        expect(orderDetail.status).toBe(404);

        const createPaymentRes = await fetch(
          `${paymentUrl}/payments`,
          {
            method: 'POST',
            headers: headers(other.token),
            body: JSON.stringify(paymentBody),
          },
        );

        expect(createPaymentRes.status).toBe(404);

        expect(await createPaymentRes.json())
          .toEqual(expect.objectContaining({
            message: 'Sipariş bulunamadı',
          }));
      }

      // Yetkisiz istekler ödeme oluşturmamalı.
      const beforePayment = await payDbClient.query(
        'SELECT id FROM payments WHERE order_id = $1',
        [order.id],
      );

      expect(beforePayment.rows).toHaveLength(0);

      // Gerçek sipariş sahibi ödeme oluşturabilmeli.
      const paymentRes = await fetch(
        `${paymentUrl}/payments`,
        {
          method: 'POST',
          headers: headers(owner.token),
          body: JSON.stringify(paymentBody),
        },
      );

      expect(paymentRes.status).toBe(201);

      const payment = await paymentRes.json() as {
        id: string;
        userId: string;
        status: string;
      };

      expect(payment.userId).toBe(owner.id);
      expect(payment.status).toBe('pending');

      const originalPayment = await payDbClient.query(
        'SELECT * FROM payments WHERE id = $1',
        [payment.id],
      );

      expect(originalPayment.rows).toHaveLength(1);

      // Ödeme oluşturulduktan sonra sahiplik kontrolü devam etmeli.
      for (const other of otherUsers) {
        const existingRes = await fetch(
          `${paymentUrl}/payments`,
          {
            method: 'POST',
            headers: headers(other.token),
            body: JSON.stringify(paymentBody),
          },
        );

        expect(existingRes.status).toBe(404);

        expect(await existingRes.json())
          .toEqual(expect.objectContaining({
            message: 'Sipariş bulunamadı',
          }));

        // Başka kullanıcı ödemeyi başarılı veya başarısız yapamamalı.
        for (const result of ['success', 'failed']) {
          const processRes = await fetch(
            `${paymentUrl}/payments/${payment.id}/process`,
            {
              method: 'PATCH',
              headers: headers(other.token),
              body: JSON.stringify({
                result,
                failureReason: 'Unauthorized ownership test',
              }),
            },
          );

          expect(processRes.status).toBe(
            other.role === 'developer' ? 403 : 404,
          );
        }

        // Body üzerinden kullanıcı kimliği manipülasyonu.
        const manipulatedRes = await fetch(
          `${paymentUrl}/payments`,
          {
            method: 'POST',
            headers: headers(other.token),
            body: JSON.stringify({
              ...paymentBody,
              userId: owner.id,
            }),
          },
        );

        expect(manipulatedRes.status).toBe(400);

        const currentPayment = await payDbClient.query(
          'SELECT * FROM payments WHERE id = $1',
          [payment.id],
        );

        expect(currentPayment.rows)
          .toEqual(originalPayment.rows);

        const outboxCheck = await payDbClient.query(
          'SELECT id FROM outbox_events WHERE aggregate_id = $1',
          [payment.id],
        );

        expect(outboxCheck.rows).toHaveLength(0);
      }

      // Ödeme işleme sırasında sahiplik manipülasyonu.
      const manipulatedProcess = await fetch(
        `${paymentUrl}/payments/${payment.id}/process`,
        {
          method: 'PATCH',
          headers: headers(owner.token),
          body: JSON.stringify({
            result: 'failed',
            failureReason: 'Manipulation test',
            userId: otherUsers[0].id,
          }),
        },
      );

      expect(manipulatedProcess.status).toBe(400);

      const unchangedPayment = await payDbClient.query(
        'SELECT * FROM payments WHERE id = $1',
        [payment.id],
      );

      expect(unchangedPayment.rows)
        .toEqual(originalPayment.rows);

      // Gerçek ödeme sahibi işlemi tamamlayabilmeli.
      const successRes = await fetch(
        `${paymentUrl}/payments/${payment.id}/process`,
        {
          method: 'PATCH',
          headers: headers(owner.token),
          body: JSON.stringify({
            result: 'success',
          }),
        },
      );

      expect(successRes.status).toBe(200);

      const finalPayment = await payDbClient.query(
        'SELECT * FROM payments WHERE order_id = $1',
        [order.id],
      );

      expect(finalPayment.rows).toHaveLength(1);
      expect(finalPayment.rows[0].status).toBe('success');
      expect(finalPayment.rows[0].user_id).toBe(owner.id);
      expect(finalPayment.rows[0].failure_reason).toBeNull();

      // Başarılı ödeme için yalnızca payment.succeeded outbox kaydı oluşmalı.
      const finalOutbox = await payDbClient.query(
        'SELECT event_type FROM outbox_events WHERE aggregate_id = $1',
        [payment.id],
      );

      expect(finalOutbox.rows).toHaveLength(1);
      expect(finalOutbox.rows[0].event_type).toBe('payment.succeeded');

      // İlgili ödeme için incident oluşmamalı.
      const incidentRes = await fetch(
        `${incidentUrl}/incidents`,
        {
          headers: headers(owner.token),
        },
      );

      expect(incidentRes.status).toBe(200);

      const incidents = await incidentRes.json() as Array<{
        description: string;
      }>;

      expect(
        incidents.some(
          incident => incident.description.includes(payment.id),
        ),
      ).toBe(false);

    } finally {
      await Promise.allSettled([
        authDbClient.end(),
        payDbClient.end(),
      ]);
    }

  }, 45_000);
});
