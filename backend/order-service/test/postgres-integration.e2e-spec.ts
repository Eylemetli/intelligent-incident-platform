import 'dotenv/config';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import { Client } from 'pg';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { Order, OrderStatus } from '../src/orders/entities/order.entity';
import { CreateOrdersTable1793709965597 } from '../src/database/migrations/1793709965597-CreateOrdersTable';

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
      entities: [Order],
      migrations: [CreateOrdersTable1793709965597],
      synchronize: false,
    });
    await ds.initialize();
    await ds.runMigrations();
    await ds.destroy();

    process.env.DB_DATABASE = testDbName;
    process.env.JWT_SECRET = 'pg-integration-shared-jwt-secret';

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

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
    }
    if (originalJwtSecret !== undefined) {
      process.env.JWT_SECRET = originalJwtSecret;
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
    });
    const otherToken = await jwtService.signAsync({
      sub: otherId,
      email: 'other@example.com',
      role: 'admin',
    });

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
});
