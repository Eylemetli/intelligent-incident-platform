import 'dotenv/config';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import request from 'supertest';
import { DataSource } from 'typeorm';
import {
  Incident,
  IncidentSeverity,
  IncidentStatus,
} from '../src/incidents/entities/incident.entity';
import { MonitoringAlertStatus } from '../src/incidents/enums/monitoring-alert-status.enum';
import { NotificationDelivery } from '../src/notifications/entities/notification-delivery.entity';
import { NotificationChannel } from '../src/notifications/enums/notification-channel.enum';
import { NotificationEventType } from '../src/notifications/enums/notification-event-type.enum';
import { NotificationStatus } from '../src/notifications/enums/notification-status.enum';
import { CreateIncidentsTable1793900654570 } from '../src/database/migrations/1793900654570-CreateIncidentsTable';
import { AddIncidentEventId1793959105774 } from '../src/database/migrations/1793959105774-AddIncidentEventId';
import { AddMonitoringFieldsToIncidents1796484302246 } from '../src/database/migrations/1796484302246-AddMonitoringFieldsToIncidents';
import { StandardizeIncidentTimestamps1796490131801 } from '../src/database/migrations/1796490131801-StandardizeIncidentTimestamps';
import { CreateNotificationDeliveries1796584055479 } from '../src/database/migrations/1796584055479-CreateNotificationDeliveries';

describe('Incident Service PostgreSQL & Notification Queue Integration (Isolated DB)', () => {
  const testDbName = `iip_test_incident_${Date.now()}`;
  const originalEnv = {
    DB_DATABASE: process.env.DB_DATABASE,
    JWT_SECRET: process.env.JWT_SECRET,
    INTERNAL_SERVICE_KEY: process.env.INTERNAL_SERVICE_KEY,
  };

  const internalKey = 'pg-internal-key-test-only-123456789';
  let app: INestApplication;
  let jwtService: JwtService;
  let dataSource: DataSource;
  let adminClient: Client;

  beforeAll(async () => {
    const host = process.env.DB_HOST ?? '127.0.0.1';
    const port = Number(process.env.DB_PORT ?? 5432);
    const user = process.env.DB_USERNAME ?? 'incident_user';
    const password = process.env.DB_PASSWORD;

    adminClient = new Client({
      host,
      port,
      user,
      password,
      database: 'postgres',
    });
    await adminClient.connect();
    await adminClient.query(`CREATE DATABASE "${testDbName}"`);

    const extClient = new Client({
      host,
      port,
      user,
      password,
      database: testDbName,
    });
    await extClient.connect();
    await extClient.query('CREATE EXTENSION IF NOT EXISTS "uuid-ossp"');
    await extClient.end();

    const migrationDs = new DataSource({
      type: 'postgres',
      host,
      port,
      username: user,
      password,
      database: testDbName,
      entities: [Incident, NotificationDelivery],
      migrations: [
        CreateIncidentsTable1793900654570,
        AddIncidentEventId1793959105774,
        AddMonitoringFieldsToIncidents1796484302246,
        StandardizeIncidentTimestamps1796490131801,
        CreateNotificationDeliveries1796584055479,
      ],
      synchronize: false,
    });
    await migrationDs.initialize();
    await migrationDs.runMigrations();
    await migrationDs.destroy();

    // Geçici test veritabanı ve test anahtarları
    process.env.DB_DATABASE = testDbName;
    process.env.JWT_SECRET = 'pg-integration-shared-jwt-secret-test-only';
    process.env.INTERNAL_SERVICE_KEY = internalKey;

    // Environment hazırlandıktan sonra modülü yükle
    const { AppModule } = await import('../src/app.module.js');

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    const appDataSource = moduleFixture.get(DataSource);
    expect(appDataSource.options.database).toBe(testDbName);

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();

    jwtService = moduleFixture.get<JwtService>(JwtService);
    dataSource = moduleFixture.get<DataSource>(DataSource);
  }, 30_000);

  afterAll(async () => {
    if (app) {
      await app.close();
    }
    Object.entries(originalEnv).forEach(([k, v]) => {
      if (v !== undefined) {
        process.env[k] = v;
      } else {
        delete process.env[k];
      }
    });
    if (adminClient) {
      await adminClient.query(
        `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
        [testDbName],
      );
      await adminClient.query(`DROP DATABASE IF EXISTS "${testDbName}"`);
      await adminClient.end();
    }
  }, 30_000);

  it('eşzamanlı internal/monitoring idempotency, SKIP LOCKED claim, sıralama ve kilit kurtarmayı gerçek PostgreSQL üzerinde doğrulamalı', async () => {
    const adminToken = await jwtService.signAsync({
      sub: '550e8400-e29b-41d4-a716-446655440500',
      email: 'admin@example.com',
      role: 'admin',
    }, { expiresIn: 900 });

    // 1. Eşzamanlı application eventId idempotency.
    const eventId = randomUUID();
    const internalBody = {
      eventId,
      title: 'Outbox PG Test',
      description: 'Concurrent duplicate test',
      sourceService: 'payment-service',
      severity: IncidentSeverity.HIGH,
    };

    const [i1, i2] = await Promise.all([
      request(app.getHttpServer())
        .post('/incidents/internal')
        .set('X-Service-Key', internalKey)
        .send(internalBody),
      request(app.getHttpServer())
        .post('/incidents/internal')
        .set('X-Service-Key', internalKey)
        .send(internalBody),
    ]);
    expect([200, 201]).toContain(i1.status);
    expect([200, 201]).toContain(i2.status);
    expect(i1.body.id).toBe(i2.body.id);

    // 2. Eşzamanlı monitoring firing alert -> tek incident + 2 bildirim (EMAIL, TELEGRAM).
    const firingBody = {
      alertName: 'HighLatency',
      fingerprint: 'fp-pg-latency',
      status: MonitoringAlertStatus.FIRING,
      sourceService: 'order-service',
      severity: IncidentSeverity.CRITICAL,
      title: 'High Latency',
      description: 'P99 > 2s',
      startsAt: '2026-12-10T12:00:00Z',
    };

    const [a1, a2] = await Promise.all([
      request(app.getHttpServer())
        .post('/incidents/alerts')
        .set('X-Service-Key', internalKey)
        .send(firingBody),
      request(app.getHttpServer())
        .post('/incidents/alerts')
        .set('X-Service-Key', internalKey)
        .send(firingBody),
    ]);
    expect(a1.status).toBe(200);
    expect(a2.status).toBe(200);
    expect(a1.body.id).toBe(a2.body.id);

    const deliveryRepo = dataSource.getRepository(NotificationDelivery);
    const openedDeliveries = await deliveryRepo.find({
      where: { incidentId: a1.body.id, eventType: NotificationEventType.OPENED },
    });
    expect(openedDeliveries).toHaveLength(2);

    // 3. Eşzamanlı 2 worker claim çağrısı -> SKIP LOCKED sayesinde toplamda 2 benzersiz kayıt alınmalı.
    const [claimA, claimB] = await Promise.all([
      request(app.getHttpServer())
        .post('/notifications/internal/claim')
        .set('X-Service-Key', internalKey),
      request(app.getHttpServer())
        .post('/notifications/internal/claim')
        .set('X-Service-Key', internalKey),
    ]);
    const claimedAll = [...claimA.body, ...claimB.body] as Array<{
      id: string;
      channel: NotificationChannel;
      lockId: string;
    }>;
    expect(claimedAll).toHaveLength(2);
    expect(new Set(claimedAll.map((d) => d.id)).size).toBe(2);

    const emailOpened = claimedAll.find(
      (d) => d.channel === NotificationChannel.EMAIL,
    )!;
    const telegramOpened = claimedAll.find(
      (d) => d.channel === NotificationChannel.TELEGRAM,
    )!;

    // 4. Incident RESOLVED olsun; EMAIL OPENED -> SENT, TELEGRAM OPENED -> FAILED olsun.
    await request(app.getHttpServer())
      .post('/incidents/alerts')
      .set('X-Service-Key', internalKey)
      .send({
        ...firingBody,
        status: MonitoringAlertStatus.RESOLVED,
        endsAt: '2026-12-10T12:05:00Z',
      })
      .expect(200);

    await request(app.getHttpServer())
      .post(`/notifications/internal/${emailOpened.id}/renew`)
      .set('X-Service-Key', internalKey)
      .send({ lockId: emailOpened.lockId })
      .expect(200);

    await request(app.getHttpServer())
      .patch(`/notifications/internal/${emailOpened.id}/sent`)
      .set('X-Service-Key', internalKey)
      .send({ lockId: emailOpened.lockId })
      .expect(200);

    await request(app.getHttpServer())
      .patch(`/notifications/internal/${telegramOpened.id}/failed`)
      .set('X-Service-Key', internalKey)
      .send({
        lockId: telegramOpened.lockId,
        errorMessage: 'Telegram API 503',
      })
      .expect(200);

    // 5. Açılış-çözüm sıralaması ve kanal bağımsızlığı:
    // EMAIL RESOLVED claim edilmeli; TELEGRAM RESOLVED ise TELEGRAM OPENED bitmediği için bloklanmalı!
    const nextClaim = await request(app.getHttpServer())
      .post('/notifications/internal/claim')
      .set('X-Service-Key', internalKey)
      .expect(200);

    expect(nextClaim.body).toHaveLength(1);
    expect(nextClaim.body[0].channel).toBe(NotificationChannel.EMAIL);
    expect(nextClaim.body[0].eventType).toBe(NotificationEventType.RESOLVED);

    // 6. Resolved-before-firing: çözümlenmiş olay geç gelen firing ile yeniden açılmamalı.
    const lateFiringRes = await request(app.getHttpServer())
      .post('/incidents/alerts')
      .set('X-Service-Key', internalKey)
      .send(firingBody)
      .expect(200);
    expect(lateFiringRes.body.status).toBe(IncidentStatus.RESOLVED);

    await request(app.getHttpServer())
      .patch(`/incidents/${a1.body.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: IncidentStatus.OPEN })
      .expect(409);

    const readyRes = await request(app.getHttpServer())
      .get('/health/ready')
      .expect(200);
    expect(readyRes.body.status).toBe('ok');
  });
});
