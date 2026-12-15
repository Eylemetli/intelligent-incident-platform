import 'dotenv/config';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import { Client } from 'pg';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { Order, OrderStatus } from '../src/orders/entities/order.entity';
import { OrderPaymentReservation } from '../src/orders/entities/order-payment-reservation.entity';
import { CreateOrdersTable1793709965597 } from '../src/database/migrations/1793709965597-CreateOrdersTable';
import { AddOrderPaymentReservations1797270000000 } from '../src/database/migrations/1797270000000-AddOrderPaymentReservations';
import { randomUUID } from 'crypto';
import { UserRole } from '../src/auth/enums/user-role.enum';

describe('Order Service PostgreSQL Integration (Isolated DB)', () => {
  const testDbName = `iip_test_order_${Date.now()}`;
  const originalDbName = process.env.DB_DATABASE;
  const originalJwtSecret = process.env.JWT_SECRET;

  let app: INestApplication;
  let jwtService: JwtService;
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

    const ds = new DataSource({
      type: 'postgres',
      host,
      port,
      username: user,
      password,
      database: testDbName,
      entities: [Order, OrderPaymentReservation],
      migrations: [
        CreateOrdersTable1793709965597,
        AddOrderPaymentReservations1797270000000,
      ],
      synchronize: false,
    });
    await ds.initialize();
    await ds.runMigrations();
    await ds.destroy();

    // Geçici test veritabanının kullanılmasını sağla
    process.env.DB_DATABASE = testDbName;
    process.env.JWT_SECRET = 'pg-integration-shared-jwt-secret-test-only';
    process.env.INTERNAL_SERVICE_KEY = 'pg-integration-internal-key-test-only';

    // Environment hazırlandıktan sonra AppModule yüklenir
    const { AppModule } = await import('../src/app.module.js');

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    // Bağlanılan veritabanını doğrula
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
  }, 30_000);

  afterAll(async () => {
    if (app) {
      await app.close();
    }
    if (originalDbName !== undefined) {
      process.env.DB_DATABASE = originalDbName;
    } else {
      delete process.env.DB_DATABASE;
    }

    if (originalJwtSecret !== undefined) {
      process.env.JWT_SECRET = originalJwtSecret;
    } else {
      delete process.env.JWT_SECRET;
    }
    if (adminClient) {
      await adminClient.query(
        `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
        [testDbName],
      );
      await adminClient.query(`DROP DATABASE IF EXISTS "${testDbName}"`);
      await adminClient.end();
    }
  }, 30_000);

  it('gerçek PostgreSQL üzerinde sipariş oluşturma, sahiplik, onay/iptal ve health check doğrulamalı', async () => {
    const ownerId = '550e8400-e29b-41d4-a716-446655440100';
    const otherId = '550e8400-e29b-41d4-a716-446655440200';

    const adminToken = await jwtService.signAsync({
      sub: ownerId,
      email: 'owner@example.com',
      role: 'admin',
    }, { expiresIn: 900 });

    const otherToken = await jwtService.signAsync({
      sub: otherId,
      email: 'other@example.com',
      role: 'admin',
    }, { expiresIn: 900 });

    const createRes = await request(app.getHttpServer())
      .post('/orders')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ totalAmount: 420.5, currency: 'try' })
      .expect(201);

    const orderId = createRes.body.id as string;
    expect(createRes.body.status).toBe(OrderStatus.PENDING);
    expect(createRes.body.currency).toBe('TRY');

    await request(app.getHttpServer())
      .get(`/orders/${orderId}`)
      .set('Authorization', `Bearer ${otherToken}`)
      .expect(404);

    const confirmRes = await request(app.getHttpServer())
      .patch(`/orders/${orderId}/confirm`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(confirmRes.body.status).toBe(OrderStatus.CONFIRMED);

    const cancelRes = await request(app.getHttpServer())
      .patch(`/orders/${orderId}/cancel`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(cancelRes.body.status).toBe(OrderStatus.CANCELLED);

    const readyRes = await request(app.getHttpServer())
      .get('/health/ready')
      .expect(200);
    expect(readyRes.body.status).toBe('ok');
  });

  it('gerçek PostgreSQL üzerinde kaynak sahipliğini ve veri bütünlüğünü korumalı', async () => {
    const ownerId = randomUUID();
    const otherUserId = randomUUID();

    const ownerToken = await jwtService.signAsync({
      sub: ownerId,
      email: 'owner-security@example.com',
      role: UserRole.ADMIN,
    }, { expiresIn: 900 });

    const repository = app
      .get(DataSource)
      .getRepository(Order);

    // Yalnızca geçici test veritabanında çalıştığımızı doğrula.
    expect(app.get(DataSource).options.database)
      .toBe(testDbName);

    const createRes = await request(app.getHttpServer())
      .post('/orders')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        totalAmount: 500,
        currency: 'TRY',
      })
      .expect(201);

    const orderId = createRes.body.id as string;

    const originalOrder = await repository.findOneByOrFail({
      id: orderId,
    });

    expect(originalOrder.userId).toBe(ownerId);
    expect(originalOrder.status).toBe(OrderStatus.PENDING);

    const originalCount = await repository.count();

    // Her rol için sahiplik güvenliğini doğrula.
    for (const role of Object.values(UserRole)) {
      const otherToken = await jwtService.signAsync({
        sub: otherUserId,
        email: `${role}@example.com`,
        role,
      }, { expiresIn: 900 });

      const listRes = await request(app.getHttpServer())
        .get('/orders')
        .set('Authorization', `Bearer ${otherToken}`)
        .expect(200);

      expect(listRes.body).toEqual([]);

      await request(app.getHttpServer())
        .get(`/orders/${orderId}`)
        .set('Authorization', `Bearer ${otherToken}`)
        .expect(404);

      await request(app.getHttpServer())
        .patch(`/orders/${orderId}/cancel`)
        .set('Authorization', `Bearer ${otherToken}`)
        .expect(404);

      await request(app.getHttpServer())
        .patch(`/orders/${orderId}/confirm`)
        .set('Authorization', `Bearer ${otherToken}`)
        .expect(role === UserRole.DEVELOPER ? 403 : 404);

      // Başka kullanıcı adına sipariş oluşturulamamalı.
      await request(app.getHttpServer())
        .post('/orders')
        .set('Authorization', `Bearer ${otherToken}`)
        .send({
          totalAmount: 100,
          currency: 'TRY',
          userId: ownerId,
        })
        .expect(400);

      // Her yetkisiz işlem grubundan sonra gerçek DB kontrolü.
      const currentOrder = await repository.findOneByOrFail({
        id: orderId,
      });

      expect(currentOrder).toEqual(originalOrder);

      expect(await repository.count())
        .toBe(originalCount);
    }

    // Gerçek sipariş sahibi işlem yapabilmeli.
    await request(app.getHttpServer())
      .patch(`/orders/${orderId}/confirm`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);

    const confirmedOrder = await repository.findOneByOrFail({
      id: orderId,
    });

    expect(confirmedOrder.status)
      .toBe(OrderStatus.CONFIRMED);

    expect(confirmedOrder.userId).toBe(ownerId);
  });

  async function createFreshOrderForOwner(
    ownerId: string,
    role: UserRole = UserRole.ADMIN,
  ) {
    const token = await jwtService.signAsync(
      { sub: ownerId, email: `concurrency-${ownerId}@example.com`, role },
      { expiresIn: 900 },
    );

    const createRes = await request(app.getHttpServer())
      .post('/orders')
      .set('Authorization', `Bearer ${token}`)
      .send({ totalAmount: 325.75, currency: 'TRY' })
      .expect(201);

    return {
      orderId: createRes.body.id as string,
      orderNumber: createRes.body.orderNumber as string,
      token,
    };
  }

  function assertOrderContract(
    body: Record<string, unknown>,
    expectedOrderId: string,
    expectedUserId: string,
    expectedStatus: OrderStatus,
  ) {
    expect(body.id).toBe(expectedOrderId);
    expect(body.userId).toBe(expectedUserId);
    expect(typeof body.orderNumber).toBe('string');
    expect(body.totalAmount).toBe('325.75');
    expect(body.currency).toBe('TRY');
    expect(body.status).toBe(expectedStatus);
    expect(Number.isNaN(Date.parse(String(body.createdAt)))).toBe(false);
    expect(Number.isNaN(Date.parse(String(body.updatedAt)))).toBe(false);
  }

  it('Test 1: eş zamanlı iki confirm isteğinden yalnızca biri 200 diğeri 409 döner', async () => {
    const ownerId = '30000000-0000-4000-8000-000000000001';
    const { orderId, token } = await createFreshOrderForOwner(ownerId);

    const [resA, resB] = await Promise.all([
      request(app.getHttpServer())
        .patch(`/orders/${orderId}/confirm`)
        .set('Authorization', `Bearer ${token}`),
      request(app.getHttpServer())
        .patch(`/orders/${orderId}/confirm`)
        .set('Authorization', `Bearer ${token}`),
    ]);

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);

    const winner = resA.status === 200 ? resA : resB;
    assertOrderContract(winner.body, orderId, ownerId, OrderStatus.CONFIRMED);

    const persisted = await app.get(DataSource).getRepository(Order).findOneByOrFail({
      id: orderId,
    });
    expect(persisted.status).toBe(OrderStatus.CONFIRMED);
    expect(persisted.userId).toBe(ownerId);
  });

  it('Test 2: eş zamanlı iki cancel isteğinden yalnızca biri 200 diğeri 409 döner', async () => {
    const ownerId = '30000000-0000-4000-8000-000000000002';
    const { orderId, token } = await createFreshOrderForOwner(ownerId);

    const [resA, resB] = await Promise.all([
      request(app.getHttpServer())
        .patch(`/orders/${orderId}/cancel`)
        .set('Authorization', `Bearer ${token}`),
      request(app.getHttpServer())
        .patch(`/orders/${orderId}/cancel`)
        .set('Authorization', `Bearer ${token}`),
    ]);

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);

    const winner = resA.status === 200 ? resA : resB;
    assertOrderContract(winner.body, orderId, ownerId, OrderStatus.CANCELLED);

    const persisted = await app.get(DataSource).getRepository(Order).findOneByOrFail({
      id: orderId,
    });
    expect(persisted.status).toBe(OrderStatus.CANCELLED);
    expect(persisted.userId).toBe(ownerId);
  });

  it('Test 3: eş zamanlı confirm ve cancel sonrasında nihai durum cancelled olur ve confirm ile ezilemez', async () => {
    const ownerId = '30000000-0000-4000-8000-000000000003';
    const { orderId, token } = await createFreshOrderForOwner(ownerId);

    const [confirmRes, cancelRes] = await Promise.all([
      request(app.getHttpServer())
        .patch(`/orders/${orderId}/confirm`)
        .set('Authorization', `Bearer ${token}`),
      request(app.getHttpServer())
        .patch(`/orders/${orderId}/cancel`)
        .set('Authorization', `Bearer ${token}`),
    ]);

    expect(cancelRes.status).toBe(200);
    expect([200, 409]).toContain(confirmRes.status);
    assertOrderContract(cancelRes.body, orderId, ownerId, OrderStatus.CANCELLED);

    const persisted = await app.get(DataSource).getRepository(Order).findOneByOrFail({
      id: orderId,
    });
    expect(persisted.status).toBe(OrderStatus.CANCELLED);
    expect(persisted.userId).toBe(ownerId);

    // İptal edilmiş sipariş tekrar confirm edilememeli
    await request(app.getHttpServer())
      .patch(`/orders/${orderId}/confirm`)
      .set('Authorization', `Bearer ${token}`)
      .expect(409);
  });

  it('Test 4: cancel önce kazandığında confirm 409 döner ve cancelled durumu korunur', async () => {
    const ownerId = '30000000-0000-4000-8000-000000000004';
    const { orderId, token } = await createFreshOrderForOwner(ownerId);

    const cancelRes = await request(app.getHttpServer())
      .patch(`/orders/${orderId}/cancel`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    assertOrderContract(cancelRes.body, orderId, ownerId, OrderStatus.CANCELLED);

    await request(app.getHttpServer())
      .patch(`/orders/${orderId}/confirm`)
      .set('Authorization', `Bearer ${token}`)
      .expect(409);

    const persisted = await app.get(DataSource).getRepository(Order).findOneByOrFail({
      id: orderId,
    });
    expect(persisted.status).toBe(OrderStatus.CANCELLED);
  });

  it('Test 5: confirm önce kazandığında ardından cancel 200 döner ve nihai durum cancelled olur', async () => {
    const ownerId = '30000000-0000-4000-8000-000000000005';
    const { orderId, token } = await createFreshOrderForOwner(ownerId);

    const confirmRes = await request(app.getHttpServer())
      .patch(`/orders/${orderId}/confirm`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    assertOrderContract(confirmRes.body, orderId, ownerId, OrderStatus.CONFIRMED);

    const cancelRes = await request(app.getHttpServer())
      .patch(`/orders/${orderId}/cancel`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    assertOrderContract(cancelRes.body, orderId, ownerId, OrderStatus.CANCELLED);

    const persisted = await app.get(DataSource).getRepository(Order).findOneByOrFail({
      id: orderId,
    });
    expect(persisted.status).toBe(OrderStatus.CANCELLED);
  });

  it('Test 6: dahili rezervasyon, iptal koruması, mark-paid, release-payment ve fencing gerçek PostgreSQL üzerinde çalışmalı', async () => {
    const internalKey = process.env.INTERNAL_SERVICE_KEY!;
    const ownerId = '40000000-0000-4000-8000-000000000001';
    const { orderId, token } = await createFreshOrderForOwner(ownerId);

    // Önce confirmed yap
    await request(app.getHttpServer())
      .patch(`/orders/${orderId}/confirm`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const paymentId1 = randomUUID();
    const paymentId2 = randomUUID();

    // Geçersiz/eksik X-Service-Key -> 401
    await request(app.getHttpServer())
      .post(`/internal/orders/${orderId}/reserve-payment`)
      .send({ paymentId: paymentId1, userId: ownerId })
      .expect(401);

    // Rezervasyon al (200) ve idempotent tekrar (200)
    await request(app.getHttpServer())
      .post(`/internal/orders/${orderId}/reserve-payment`)
      .set('X-Service-Key', internalKey)
      .send({ paymentId: paymentId1, userId: ownerId })
      .expect(200);

    await request(app.getHttpServer())
      .post(`/internal/orders/${orderId}/reserve-payment`)
      .set('X-Service-Key', internalKey)
      .send({ paymentId: paymentId1, userId: ownerId })
      .expect(200);

    // Rezerve edilmiş sipariş iptal edilememeli (409)
    await request(app.getHttpServer())
      .patch(`/orders/${orderId}/cancel`)
      .set('Authorization', `Bearer ${token}`)
      .expect(409);

    // Farklı paymentId ile rezervasyon reddedilmeli (409)
    await request(app.getHttpServer())
      .post(`/internal/orders/${orderId}/reserve-payment`)
      .set('X-Service-Key', internalKey)
      .send({ paymentId: paymentId2, userId: ownerId })
      .expect(409);

    // Release ve idempotent release (200), ardından gecikmiş reserve (409)
    await request(app.getHttpServer())
      .post(`/internal/orders/${orderId}/release-payment`)
      .set('X-Service-Key', internalKey)
      .send({ paymentId: paymentId1, userId: ownerId })
      .expect(200);

    await request(app.getHttpServer())
      .post(`/internal/orders/${orderId}/release-payment`)
      .set('X-Service-Key', internalKey)
      .send({ paymentId: paymentId1, userId: ownerId })
      .expect(200);

    await request(app.getHttpServer())
      .post(`/internal/orders/${orderId}/reserve-payment`)
      .set('X-Service-Key', internalKey)
      .send({ paymentId: paymentId1, userId: ownerId })
      .expect(409);

    // Yeni paymentId2 ile rezerve et ve mark-paid (200) + idempotent mark-paid (200)
    await request(app.getHttpServer())
      .post(`/internal/orders/${orderId}/reserve-payment`)
      .set('X-Service-Key', internalKey)
      .send({ paymentId: paymentId2, userId: ownerId })
      .expect(200);

    const paidRes = await request(app.getHttpServer())
      .post(`/internal/orders/${orderId}/mark-paid`)
      .set('X-Service-Key', internalKey)
      .send({ paymentId: paymentId2, userId: ownerId })
      .expect(200);
    expect(paidRes.body.status).toBe(OrderStatus.PAID);

    await request(app.getHttpServer())
      .post(`/internal/orders/${orderId}/mark-paid`)
      .set('X-Service-Key', internalKey)
      .send({ paymentId: paymentId2, userId: ownerId })
      .expect(200);

    // Paid sipariş iptal edilememeli (409)
    await request(app.getHttpServer())
      .patch(`/orders/${orderId}/cancel`)
      .set('Authorization', `Bearer ${token}`)
      .expect(409);
  });
});
