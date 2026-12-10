import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import { TypeOrmHealthIndicator } from '@nestjs/terminus';
import { getRepositoryToken } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../app.module';
import { Order, OrderStatus } from './entities/order.entity';

describe('Order Service HTTP Integration', () => {
  let app: INestApplication;
  let jwtService: JwtService;
  const ordersStore = new Map<string, Order>();

  const mockOrderRepository = {
    create: jest.fn((data: Partial<Order>) => ({
      id: randomUUID(),
      createdAt: new Date(),
      updatedAt: new Date(),
      ...data,
    })),
    save: jest.fn(async (order: Order) => {
      ordersStore.set(order.id, { ...order, updatedAt: new Date() });
      return ordersStore.get(order.id);
    }),
    find: jest.fn(async ({ where }: { where: { userId: string } }) =>
      Array.from(ordersStore.values())
        .filter((o) => o.userId === where.userId)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()),
    ),
    findOne: jest.fn(
      async ({ where }: { where: { id: string; userId: string } }) => {
        const order = ordersStore.get(where.id);
        if (!order || order.userId !== where.userId) {
          return null;
        }
        return order;
      },
    ),
  };

  beforeAll(async () => {
    const mockConfigService = {
      getOrThrow: jest.fn((key: string) => {
        const values: Record<string, string> = {
          DB_HOST: 'localhost',
          DB_PORT: '5432',
          DB_USERNAME: 'test',
          DB_PASSWORD: 'test',
          DB_DATABASE: 'test_order_db',
          JWT_SECRET: 'shared-platform-jwt-secret',
        };
        return values[key];
      }),
    };

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(ConfigService)
      .useValue(mockConfigService)
      .overrideProvider(DataSource)
      .useValue({ isInitialized: true, destroy: jest.fn() })
      .overrideProvider(getRepositoryToken(Order))
      .useValue(mockOrderRepository)
      .overrideProvider(TypeOrmHealthIndicator)
      .useValue({
        pingCheck: jest.fn().mockResolvedValue({ database: { status: 'up' } }),
      })
      .compile();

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
  });

  beforeEach(() => {
    ordersStore.clear();
    jest.clearAllMocks();
  });

  afterAll(async () => {
    await app.close();
  });

  it('Auth -> Order oluşturma, listeleme, onaylama, iptal ve sahiplik kurallarını uçtan uca doğrulamalı', async () => {
    const adminId = '550e8400-e29b-41d4-a716-446655440010';
    const otherUserId = '550e8400-e29b-41d4-a716-446655440020';

    const adminToken = await jwtService.signAsync({
      sub: adminId,
      email: 'admin@example.com',
      role: 'admin',
    });
    const devToken = await jwtService.signAsync({
      sub: adminId,
      email: 'dev@example.com',
      role: 'developer',
    });
    const otherToken = await jwtService.signAsync({
      sub: otherUserId,
      email: 'other@example.com',
      role: 'admin',
    });

    // Token olmadan erişim reddedilmeli.
    await request(app.getHttpServer()).get('/orders').expect(401);

    // Geçersiz DTO reddedilmeli.
    await request(app.getHttpServer())
      .post('/orders')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ totalAmount: -50, currency: 'TRY' })
      .expect(400);

    // Sipariş oluştur.
    const createRes = await request(app.getHttpServer())
      .post('/orders')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ totalAmount: 350.25, currency: 'try' })
      .expect(201);

    const orderId = createRes.body.id as string;
    expect(createRes.body.status).toBe(OrderStatus.PENDING);
    expect(createRes.body.currency).toBe('TRY');
    expect(createRes.body.totalAmount).toBe('350.25');

    // Geçersiz UUID parametresi reddedilmeli.
    await request(app.getHttpServer())
      .get('/orders/not-a-uuid')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(400);

    // Başka kullanıcı kendi listesinde göremez ve detayda 404 alır.
    const otherListRes = await request(app.getHttpServer())
      .get('/orders')
      .set('Authorization', `Bearer ${otherToken}`)
      .expect(200);
    expect(otherListRes.body).toEqual([]);

    await request(app.getHttpServer())
      .get(`/orders/${orderId}`)
      .set('Authorization', `Bearer ${otherToken}`)
      .expect(404);

    // Developer rolü onaylama yapamamalı (403).
    await request(app.getHttpServer())
      .patch(`/orders/${orderId}/confirm`)
      .set('Authorization', `Bearer ${devToken}`)
      .expect(403);

    // Admin rolü onaylayabilmeli (200) -> tekrar onay 409 dönmeli.
    const confirmRes = await request(app.getHttpServer())
      .patch(`/orders/${orderId}/confirm`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(confirmRes.body.status).toBe(OrderStatus.CONFIRMED);

    await request(app.getHttpServer())
      .patch(`/orders/${orderId}/confirm`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(409);

    // Onaylı sipariş iptal edilebilmeli -> tekrar iptal 409 dönmeli.
    const cancelRes = await request(app.getHttpServer())
      .patch(`/orders/${orderId}/cancel`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(cancelRes.body.status).toBe(OrderStatus.CANCELLED);

    await request(app.getHttpServer())
      .patch(`/orders/${orderId}/cancel`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(409);

    // Health ve Prometheus metrics endpoint'leri çalışmalı.
    await request(app.getHttpServer()).get('/health/live').expect(200);
    await request(app.getHttpServer()).get('/health/ready').expect(200);
    const metricsRes = await request(app.getHttpServer())
      .get('/metrics')
      .expect(200);
    expect(metricsRes.text).toContain('http_requests_total');
  });
});
