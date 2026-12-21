import 'dotenv/config';
import { HttpService } from '@nestjs/axios';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import { Client } from 'pg';
import { of, throwError } from 'rxjs';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { IncidentClientService } from '../src/incident-client/incident-client.service';
import { MetricsService } from '../src/metrics/metrics.service';
import {
  OutboxEvent,
  OutboxStatus,
} from '../src/outbox/entities/outbox-event.entity';
import { OutboxWorker } from '../src/outbox/outbox.worker';
import {
  Payment,
  PaymentProcessingState,
  PaymentStatus,
} from '../src/payments/entities/payment.entity';
import { PaymentCoordinationService } from '../src/payments/payment-coordination.service';
import { PaymentRecoveryWorker } from '../src/payments/payment-recovery.worker';
import { PaymentProcessResult } from '../src/payments/dto/process-payment.dto';
import { CreatePaymentsTable1793792952007 } from '../src/database/migrations/1793792952007-CreatePaymentsTable';
import { AddUniquePaymentOrderId1793798088500 } from '../src/database/migrations/1793798088500-AddUniquePaymentOrderId';
import { CreateOutboxEventsTable1793956919622 } from '../src/database/migrations/1793956919622-CreateOutboxEventsTable';
import { AddOutboxLeaseFields1794055778583 } from '../src/database/migrations/1794055778583-AddOutboxLeaseFields';
import { StandardizePaymentAndOutboxTimestamps1796501635098 } from '../src/database/migrations/1796501635098-StandardizePaymentAndOutboxTimestamps';
import { AddPaymentProcessingCoordination1797280000000 } from '../src/database/migrations/1797280000000-AddPaymentProcessingCoordination';
import { AddPaymentRecoveryLeaseFields1797290000000 } from '../src/database/migrations/1797290000000-AddPaymentRecoveryLeaseFields';
import { randomUUID } from 'crypto';
import { UserRole } from '../src/auth/enums/user-role.enum';

describe('Payment Service PostgreSQL & Outbox Integration (Isolated DB)', () => {
  const testDbName = `iip_test_payment_${Date.now()}`;
  const originalEnv = {
    DB_DATABASE: process.env.DB_DATABASE,
    JWT_SECRET: process.env.JWT_SECRET,
    ORDER_SERVICE_URL: process.env.ORDER_SERVICE_URL,
    INCIDENT_SERVICE_URL: process.env.INCIDENT_SERVICE_URL,
    INTERNAL_SERVICE_KEY: process.env.INTERNAL_SERVICE_KEY,
  };

  let app: INestApplication;
  let jwtService: JwtService;
  let dataSource: DataSource;
  let outboxWorker: OutboxWorker;
  let adminClient: Client;

  const mockHttpService = {
    get: jest.fn(),
    post: jest.fn(),
  };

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
      entities: [Payment, OutboxEvent],
      migrations: [
        CreatePaymentsTable1793792952007,
        AddUniquePaymentOrderId1793798088500,
        CreateOutboxEventsTable1793956919622,
        AddOutboxLeaseFields1794055778583,
        StandardizePaymentAndOutboxTimestamps1796501635098,
        AddPaymentProcessingCoordination1797280000000,
        AddPaymentRecoveryLeaseFields1797290000000,
      ],
      synchronize: false,
    });
    await migrationDs.initialize();
    await migrationDs.runMigrations();
    await migrationDs.destroy();

    // Geçici test veritabanı ve test anahtarları
    process.env.DB_DATABASE = testDbName;
    process.env.JWT_SECRET = 'pg-integration-shared-jwt-secret-test-only';
    process.env.ORDER_SERVICE_URL = 'http://order-service:3002';
    process.env.INCIDENT_SERVICE_URL = 'http://incident-service:3004';
    process.env.INTERNAL_SERVICE_KEY = 'pg-internal-key-test-only-123456789';

    // Environment hazırlandıktan sonra AppModule yüklenir
    const { AppModule } = await import('../src/app.module.js');
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(HttpService)
      .useValue(mockHttpService)
      .compile();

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
    outboxWorker = moduleFixture.get<OutboxWorker>(OutboxWorker);
  }, 30_000);

  beforeEach(() => {
    mockHttpService.post.mockImplementation(
      (url: string, body?: { paymentId?: string; userId?: string }) => {
        if (url.includes('/reserve-payment')) {
          const match = url.match(/\/internal\/orders\/([^/]+)\/reserve-payment/);
          return of({
            data: {
              id: match?.[1] ?? '',
              userId: body?.userId ?? '',
              status: 'confirmed',
              paymentReservationId: body?.paymentId ?? '',
            },
            status: 200,
          });
        }
        return of({ data: { id: 'incident-1' }, status: 201 });
      },
    );
  });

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

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('timestamptz kolon tiplerini, atomik outbox kaydını, SKIP LOCKED eşzamanlılığını ve lease recovery davranışını gerçek PostgreSQL üzerinde doğrulamalı', async () => {
    // 1. Tüm tarih kolonları timestamptz olmalı.
    const cols = await dataSource.query(`
      SELECT table_name, column_name, data_type
      FROM information_schema.columns
      WHERE (table_name = 'payments' AND column_name IN ('created_at', 'updated_at'))
         OR (table_name = 'outbox_events' AND column_name IN ('created_at', 'next_attempt_at', 'sent_at', 'locked_at'))
    `);
    expect(cols).toHaveLength(6);
    for (const col of cols as Array<{ data_type: string }>) {
      expect(col.data_type).toBe('timestamp with time zone');
    }

    const userId = '550e8400-e29b-41d4-a716-446655440301';
    const orderId = '550e8400-e29b-41d4-a716-446655440302';
    const adminToken = await jwtService.signAsync({
      sub: userId,
      email: 'admin@example.com',
      role: 'admin',
    }, { expiresIn: 900 });

    mockHttpService.get.mockReturnValue(
      of({
        data: {
          id: orderId,
          userId,
          totalAmount: '250.00',
          currency: 'TRY',
          status: 'confirmed',
        },
        status: 200,
      }),
    );

    // 2. Eşzamanlı aynı sipariş için ödeme oluşturma -> unique constraint idempotency.
    const [p1, p2] = await Promise.all([
      request(app.getHttpServer())
        .post('/payments')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ orderId, amount: 250, currency: 'TRY' }),
      request(app.getHttpServer())
        .post('/payments')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ orderId, amount: 250, currency: 'TRY' }),
    ]);

    expect([200, 201]).toContain(p1.status);
    expect([200, 201]).toContain(p2.status);
    expect(p1.body.id).toBe(p2.body.id);

    const paymentId = p1.body.id as string;

    // 3. Başarısız ödeme -> Payment + Outbox atomik yazımı.
    await request(app.getHttpServer())
      .patch(`/payments/${paymentId}/process`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        result: PaymentProcessResult.FAILED,
        failureReason: 'PostgreSQL integration test failure',
      })
      .expect(200);

    const outboxRepo = dataSource.getRepository(OutboxEvent);
    const events = await outboxRepo.find({ where: { aggregateId: paymentId } });
    expect(events).toHaveLength(2);
    expect(events.map((event) => event.eventType).sort()).toEqual([
      'payment.failed',
      'payment.reservation_release',
    ]);
    expect(events.every((event) => event.status === OutboxStatus.PENDING)).toBe(
      true,
    );

    // 4. İkinci worker ile FOR UPDATE SKIP LOCKED eşzamanlılığı: event yalnızca 1 kez gönderilmeli.
    const secondWorker = new OutboxWorker(
      outboxRepo,
      app.get(IncidentClientService),
      dataSource,
      app.get(MetricsService),
    );

    await Promise.all([
      outboxWorker.processPendingEvents(),
      secondWorker.processPendingEvents(),
    ]);

    expect(mockHttpService.post.mock.calls.length).toBeGreaterThanOrEqual(2);

    const sentEvent = await outboxRepo.findOneByOrFail({ id: events[0].id });
    expect(sentEvent.status).toBe(OutboxStatus.SENT);
    expect(sentEvent.sentAt).toBeInstanceOf(Date);
    expect(sentEvent.lockedAt).toBeNull();
    expect(sentEvent.lockedBy).toBeNull();

    // sentAt ile createdAt arasındaki fark gerçek işlem süresi olmalı (+3 saat sapması olmamalı).
    const diffMs = Math.abs(
      sentEvent.sentAt!.getTime() - sentEvent.createdAt.getTime(),
    );
    expect(diffMs).toBeLessThan(60_000);

    // 5. Süresi dolmuş kilit recovery ve retry backoff testi.
    const orderId2 = '550e8400-e29b-41d4-a716-446655440303';
    mockHttpService.get.mockReturnValue(
      of({
        data: {
          id: orderId2,
          userId,
          totalAmount: '100.00',
          currency: 'TRY',
          status: 'confirmed',
        },
        status: 200,
      }),
    );

    const p3 = await request(app.getHttpServer())
      .post('/payments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ orderId: orderId2, amount: 100, currency: 'TRY' })
      .expect(201);

    await request(app.getHttpServer())
      .patch(`/payments/${p3.body.id}/process`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        result: PaymentProcessResult.FAILED,
        failureReason: 'Lease timeout recovery test',
      })
      .expect(200);

    // Kaydı 120 saniye önce kilitlenmiş PROCESSING durumuna çek.
    await dataSource.query(
      `UPDATE outbox_events SET status = 'processing', locked_at = now() - interval '120 seconds', locked_by = 'dead-worker' WHERE aggregate_id = $1`,
      [p3.body.id],
    );

    mockHttpService.post.mockReturnValueOnce(
      throwError(() => new Error('Incident down')),
    );
    await outboxWorker.processPendingEvents();

    const retried = await outboxRepo.findOneByOrFail({
      aggregateId: p3.body.id,
    });
    expect(retried.status).toBe(OutboxStatus.PENDING);
    expect(retried.attempts).toBe(1);
    expect(retried.nextAttemptAt.getTime()).toBeGreaterThan(Date.now() + 5000);
  });

  it('outbox unique constraint ihlalinde transaction rollback ile payment durumunu PENDING bırakmalı', async () => {
    const userId = '550e8400-e29b-41d4-a716-446655440401';
    const orderId = '550e8400-e29b-41d4-a716-446655440402';
    const adminToken = await jwtService.signAsync({
      sub: userId,
      email: 'admin@example.com',
      role: 'admin',
    }, { expiresIn: 900 });

    mockHttpService.get.mockReturnValue(
      of({
        data: {
          id: orderId,
          userId,
          totalAmount: '75.00',
          currency: 'TRY',
          status: 'confirmed',
        },
        status: 200,
      }),
    );

    const createRes = await request(app.getHttpServer())
      .post('/payments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ orderId, amount: 75, currency: 'TRY' })
      .expect(201);

    const paymentId = createRes.body.id as string;

    // Aynı aggregateId + eventType için önceden bir outbox kaydı ekle ki process() içinde uq_outbox_event_aggregate patlasın.
    await dataSource.getRepository(OutboxEvent).save({
      eventType: 'payment.failed',
      aggregateId: paymentId,
      payload: { test: true },
      status: OutboxStatus.SENT,
      attempts: 0,
      nextAttemptAt: new Date(),
      sentAt: new Date(),
    });

    await request(app.getHttpServer())
      .patch(`/payments/${paymentId}/process`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        result: PaymentProcessResult.FAILED,
        failureReason: 'Should rollback',
      })
      .expect(500);

    const paymentAfterRollback = await dataSource
      .getRepository(Payment)
      .findOneByOrFail({ id: paymentId });
    expect(paymentAfterRollback.status).toBe(PaymentStatus.PENDING);
    expect(paymentAfterRollback.failureReason).toBeNull();
  });

  it('gerçek PostgreSQL üzerinde ödeme sahipliğini ve veri bütünlüğünü korumalı', async () => {
    const ownerId = randomUUID();
    const otherUserId = randomUUID();
    const orderId = randomUUID();

    // Geçici test veritabanında çalıştığımızı doğrula.
    expect(dataSource.options.database).toBe(testDbName);

    const paymentRepo = dataSource.getRepository(Payment);
    const outboxRepo = dataSource.getRepository(OutboxEvent);

    const ownerToken = await jwtService.signAsync({
      sub: ownerId,
      email: 'owner-security@example.com',
      role: UserRole.ADMIN,
    }, { expiresIn: 900 });

    mockHttpService.get.mockReturnValue(
      of({
        data: {
          id: orderId,
          userId: ownerId,
          totalAmount: '250.00',
          currency: 'TRY',
          status: 'confirmed',
        },
        status: 200,
      }),
    );

    const initialPaymentCount = await paymentRepo.count();
    const initialOutboxCount = await outboxRepo.count();

    // Henüz ödeme oluşturulmadan başka kullanıcıların erişimini test et.
    for (const role of Object.values(UserRole)) {
      const otherToken = await jwtService.signAsync({
        sub: otherUserId,
        email: `${role}@example.com`,
        role,
      }, { expiresIn: 900 });

      const res = await request(app.getHttpServer())
        .post('/payments')
        .set('Authorization', `Bearer ${otherToken}`)
        .send({
          orderId,
          amount: 250,
          currency: 'TRY',
        })
        .expect(404);

      expect(res.body.message).toBe('Sipariş bulunamadı');
    }

    expect(await paymentRepo.count()).toBe(initialPaymentCount);
    expect(await outboxRepo.count()).toBe(initialOutboxCount);

    // Gerçek sipariş sahibi ödeme oluşturabilmeli.
    const createRes = await request(app.getHttpServer())
      .post('/payments')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        orderId,
        amount: 250,
        currency: 'TRY',
      })
      .expect(201);

    const paymentId = createRes.body.id as string;

    const originalPayment = await paymentRepo.findOneByOrFail({
      id: paymentId,
    });

    expect(originalPayment.userId).toBe(ownerId);
    expect(originalPayment.status).toBe(PaymentStatus.PENDING);
    expect(originalPayment.failureReason).toBeNull();

    // Tüm roller için mevcut ödeme sahipliğini doğrula.
    for (const role of Object.values(UserRole)) {
      const otherToken = await jwtService.signAsync({
        sub: otherUserId,
        email: `${role}@example.com`,
        role,
      }, { expiresIn: 900 });

      // Başka kullanıcı mevcut ödeme kaydını alamamalı.
      const existingRes = await request(app.getHttpServer())
        .post('/payments')
        .set('Authorization', `Bearer ${otherToken}`)
        .send({
          orderId,
          amount: 250,
          currency: 'TRY',
        })
        .expect(404);

      expect(existingRes.body.message)
        .toBe('Sipariş bulunamadı');

      // Başarılı ve başarısız ödeme simülasyonları engellenmeli.
      for (const result of [
        PaymentProcessResult.SUCCESS,
        PaymentProcessResult.FAILED,
      ]) {
        await request(app.getHttpServer())
          .patch(`/payments/${paymentId}/process`)
          .set('Authorization', `Bearer ${otherToken}`)
          .send({
            result,
            failureReason: 'Yetkisiz işlem testi',
          })
          .expect(
            role === UserRole.DEVELOPER ? 403 : 404,
          );
      }

      // Body üzerinden kullanıcı kimliği değiştirilememeli.
      await request(app.getHttpServer())
        .post('/payments')
        .set('Authorization', `Bearer ${otherToken}`)
        .send({
          orderId,
          amount: 250,
          currency: 'TRY',
          userId: ownerId,
        })
        .expect(400);

      // Gerçek veritabanında hiçbir değişiklik olmamalı.
      const currentPayment = await paymentRepo.findOneByOrFail({
        id: paymentId,
      });

      expect(currentPayment).toEqual(originalPayment);

      expect(await paymentRepo.count())
        .toBe(initialPaymentCount + 1);

      expect(await outboxRepo.count())
        .toBe(initialOutboxCount);

      expect(await outboxRepo.countBy({
        aggregateId: paymentId,
      })).toBe(0);
    }

    // Ödeme işleme sırasında body ile sahiplik değiştirilememeli.
    await request(app.getHttpServer())
      .patch(`/payments/${paymentId}/process`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        result: PaymentProcessResult.FAILED,
        failureReason: 'Manipülasyon testi',
        userId: otherUserId,
      })
      .expect(400);

    expect(await paymentRepo.findOneByOrFail({
      id: paymentId,
    })).toEqual(originalPayment);

    expect(await outboxRepo.countBy({
      aggregateId: paymentId,
    })).toBe(0);

    // Gerçek ödeme sahibi ödeme işlemini tamamlayabilmeli.
    await request(app.getHttpServer())
      .patch(`/payments/${paymentId}/process`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        result: PaymentProcessResult.SUCCESS,
      })
      .expect(200);

    const processedPayment = await paymentRepo.findOneByOrFail({
      id: paymentId,
    });

    expect(processedPayment.status).toBe(PaymentStatus.SUCCESS);
    expect(processedPayment.userId).toBe(ownerId);
    expect(processedPayment.failureReason).toBeNull();

    // Başarılı ödeme için outbox kaydı oluşmamalı.
    expect(await outboxRepo.countBy({
      aggregateId: paymentId,
    })).toBe(1);

  }, 30_000);

  it('GET /payments ve GET /payments/:id tüm roller için gerçek PostgreSQL üzerinde sahiplik, sıralama, serileştirme ve hata sözleşmelerini doğrulamalı', async () => {
    const paymentRepo = dataSource.getRepository(Payment);
    const emptyUserId = '90000000-0000-4000-8000-000000000099';
    const nonexistentId = '99999999-9999-4999-8999-999999999999';

    // Her rol için ayrı sahip ve 2'şer ödeme kaydı oluştur (createdAt DESC, id DESC sıralama testi için)
    const roleRecords: Array<{
      role: UserRole;
      userId: string;
      token: string;
      olderId: string;
      newerId: string;
    }> = [];

    for (const [idx, role] of Object.values(UserRole).entries()) {
      const uid = `91000000-0000-4000-8000-00000000000${idx + 1}`;
      const token = await jwtService.signAsync(
        { sub: uid, email: `read-${role}@example.com`, role },
        { expiresIn: 900 },
      );

      const older = await paymentRepo.save(
        paymentRepo.create({
          orderId: `92000000-0000-4000-8000-0000000000${idx}1`,
          userId: uid,
          amount: '150.25',
          currency: 'TRY',
          status: PaymentStatus.PENDING,
          failureReason: null,
          createdAt: new Date('2026-12-14T10:00:00.000Z'),
        }),
      );

      const newer = await paymentRepo.save(
        paymentRepo.create({
          orderId: `92000000-0000-4000-8000-0000000000${idx}2`,
          userId: uid,
          amount: '300.50',
          currency: 'USD',
          status: PaymentStatus.FAILED,
          failureReason: 'Yetersiz bakiye',
          createdAt: new Date('2026-12-14T11:00:00.000Z'),
        }),
      );

      roleRecords.push({
        role,
        userId: uid,
        token,
        olderId: older.id,
        newerId: newer.id,
      });
    }

    // 1, 2, 3, 8, 9: Her rol kendi ödemelerini createdAt DESC sırasıyla görmeli ve detayını alabilmeli
    for (const rec of roleRecords) {
      const listRes = await request(app.getHttpServer())
        .get('/payments')
        .set('Authorization', `Bearer ${rec.token}`)
        .expect(200);

      expect(listRes.body).toHaveLength(2);
      expect(listRes.body[0].id).toBe(rec.newerId);
      expect(listRes.body[1].id).toBe(rec.olderId);
      expect(listRes.body[1].amount).toBe('150.25');
      expect(listRes.body[1].failureReason).toBeNull();
      expect(Number.isNaN(Date.parse(listRes.body[1].createdAt))).toBe(false);
      expect(Number.isNaN(Date.parse(listRes.body[1].updatedAt))).toBe(false);

      const detailRes = await request(app.getHttpServer())
        .get(`/payments/${rec.olderId}`)
        .set('Authorization', `Bearer ${rec.token}`)
        .expect(200);

      expect(detailRes.body.id).toBe(rec.olderId);
      expect(detailRes.body.userId).toBe(rec.userId);
      expect(detailRes.body.amount).toBe('150.25');
      expect(detailRes.body.failureReason).toBeNull();
    }

    // 4: Yabancı ve olmayan ödeme detayları özdeş 404 sözleşmesi dönmeli
    const adminRec = roleRecords.find((r) => r.role === UserRole.ADMIN)!;
    const devRec = roleRecords.find((r) => r.role === UserRole.DEVELOPER)!;

    const foreignRes = await request(app.getHttpServer())
      .get(`/payments/${devRec.olderId}`)
      .set('Authorization', `Bearer ${adminRec.token}`)
      .expect(404);

    const nonexistentRes = await request(app.getHttpServer())
      .get(`/payments/${nonexistentId}`)
      .set('Authorization', `Bearer ${adminRec.token}`)
      .expect(404);

    expect(foreignRes.body.message).toBe('Ödeme bulunamadı');
    expect(nonexistentRes.body.message).toBe(foreignRes.body.message);

    // 5: Geçersiz UUID -> 400
    await request(app.getHttpServer())
      .get('/payments/not-a-uuid')
      .set('Authorization', `Bearer ${adminRec.token}`)
      .expect(400);

    // 6: Eksik veya geçersiz JWT -> 401
    await request(app.getHttpServer()).get('/payments').expect(401);
    await request(app.getHttpServer())
      .get('/payments')
      .set('Authorization', 'Bearer invalid.jwt.token')
      .expect(401);

    // 7: Ödemesi olmayan kullanıcı boş dizi almalı
    const emptyToken = await jwtService.signAsync(
      { sub: emptyUserId, email: 'empty@example.com', role: UserRole.DEVELOPER },
      { expiresIn: 900 },
    );
    const emptyListRes = await request(app.getHttpServer())
      .get('/payments')
      .set('Authorization', `Bearer ${emptyToken}`)
      .expect(200);
    expect(emptyListRes.body).toEqual([]);

    // 10: Okuma işlemleri kayıtları değiştirmemeli
    const persisted = await paymentRepo.findOneByOrFail({ id: devRec.olderId });
    expect(persisted.status).toBe(PaymentStatus.PENDING);
    expect(persisted.failureReason).toBeNull();
  }, 30_000);

  it('eşzamanlı niyet, eşzamanlı sonuçlandırma, lease fencing, atomik terk ve worker kurtarmasını gerçek PostgreSQL üzerinde doğrulamalı', async () => {
    const coordination = app.get(PaymentCoordinationService);
    const recoveryWorker = app.get(PaymentRecoveryWorker);
    const paymentRepo = dataSource.getRepository(Payment);
    const outboxRepo = dataSource.getRepository(OutboxEvent);
    const userId = randomUUID();

    // 1. Eşzamanlı niyet edinimi (farklı sonuçlarla)
    const p1 = await paymentRepo.save(
      paymentRepo.create({
        orderId: randomUUID(),
        userId,
        amount: '150.00',
        currency: 'TRY',
        status: PaymentStatus.PENDING,
      }),
    );

    const intentResults = await Promise.allSettled([
      coordination.acquireProcessingIntent(p1.id, userId, {
        result: PaymentProcessResult.SUCCESS,
      }),
      coordination.acquireProcessingIntent(p1.id, userId, {
        result: PaymentProcessResult.FAILED,
        failureReason: 'Çakışan niyet',
      }),
    ]);

    expect(intentResults.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(intentResults.filter((r) => r.status === 'rejected')).toHaveLength(1);

    // 2. Eşzamanlı sonuçlandırma (yalnızca biri başarılı olmalı, tek outbox oluşmalı)
    await coordination.markReservationAcquired(p1.id, userId);
    const finalizeResults = await Promise.allSettled([
      coordination.finalizeCoordinatedPayment(p1.id, userId),
      coordination.finalizeCoordinatedPayment(p1.id, userId),
    ]);

    expect(finalizeResults.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(finalizeResults.filter((r) => r.status === 'rejected')).toHaveLength(1);
    expect(await outboxRepo.countBy({ aggregateId: p1.id })).toBe(1);

    // 3. Lease fencing: bayat leaseToken ile terk veya sonuçlandırma reddedilmeli
    const p2 = await paymentRepo.save(
      paymentRepo.create({
        orderId: randomUUID(),
        userId,
        amount: '200.00',
        currency: 'TRY',
        status: PaymentStatus.PENDING,
        processingState: PaymentProcessingState.RESERVING,
        processingResult: PaymentProcessResult.SUCCESS,
        recoveryLockedBy: 'active-lease-token',
        recoveryLockedAt: new Date(),
      }),
    );

    await expect(
      coordination.abandonReservingPayment(
        p2.id,
        userId,
        'stale-lease-token',
        'Bayat worker testi',
      ),
    ).rejects.toThrow();

    // Doğru leaseToken ile atomik terk ve payment.reservation_release outbox kaydı oluşmalı
    await coordination.abandonReservingPayment(
      p2.id,
      userId,
      'active-lease-token',
      'Sipariş bulunamadı',
    );

    const abandonedP2 = await paymentRepo.findOneByOrFail({ id: p2.id });
    expect(abandonedP2.processingState).toBe(PaymentProcessingState.ABANDONED);
    const releaseEvents = await outboxRepo.find({ where: { aggregateId: p2.id } });
    expect(releaseEvents).toHaveLength(1);
    expect(releaseEvents[0].eventType).toBe('payment.reservation_release');

    // 4. Servis yeniden başlatma sonrası yarım kalan RESERVED ödemenin worker tarafından kurtarılması
    const p3 = await paymentRepo.save(
      paymentRepo.create({
        orderId: randomUUID(),
        userId,
        amount: '300.00',
        currency: 'TRY',
        status: PaymentStatus.PENDING,
        processingState: PaymentProcessingState.RESERVED,
        processingResult: PaymentProcessResult.FAILED,
        processingFailureReason: 'Kurtarma testi hatası',
      }),
    );

    await recoveryWorker.recoverIncompletePayments();

    const recoveredP3 = await paymentRepo.findOneByOrFail({ id: p3.id });
    expect(recoveredP3.status).toBe(PaymentStatus.FAILED);
    expect(recoveredP3.processingState).toBe(PaymentProcessingState.COMPLETED);
    expect(recoveredP3.failureReason).toBe('Kurtarma testi hatası');
    const p3Events = await outboxRepo.find({ where: { aggregateId: p3.id } });
    expect(p3Events.map((e) => e.eventType).sort()).toEqual([
      'payment.failed',
      'payment.reservation_release',
    ]);
  }, 30_000);
});
