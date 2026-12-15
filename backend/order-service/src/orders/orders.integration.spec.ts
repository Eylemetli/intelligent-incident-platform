import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import { TypeOrmHealthIndicator } from '@nestjs/terminus';
import { getRepositoryToken } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { UserRole } from '../auth/enums/user-role.enum';

import { Order, OrderStatus } from './entities/order.entity';
import { OrderPaymentReservation } from './entities/order-payment-reservation.entity';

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
    createQueryBuilder: jest.fn(() => {
      let nextStatus: OrderStatus | undefined;
      let params: {
        id?: string;
        userId?: string;
        expectedStatus?: OrderStatus;
        allowedStatuses?: OrderStatus[];
      } = {};

      const qb: Record<string, jest.Mock> = {
        update: jest.fn().mockReturnThis(),
        set: jest.fn((values: { status?: OrderStatus }) => {
          nextStatus = values.status;
          return qb;
        }),
        where: jest.fn((_clause: string, whereParams: typeof params) => {
          params = whereParams;
          return qb;
        }),
        returning: jest.fn().mockReturnThis(),
        execute: jest.fn(async () => {
          const order = params.id ? ordersStore.get(params.id) : undefined;
          if (!order || order.userId !== params.userId) {
            return { affected: 0, raw: [] };
          }
          const allowed = params.allowedStatuses
            ? params.allowedStatuses
            : params.expectedStatus
              ? [params.expectedStatus]
              : [];
          if (!allowed.includes(order.status)) {
            return { affected: 0, raw: [] };
          }
          const updated: Order = {
            ...order,
            status: nextStatus ?? order.status,
            updatedAt: new Date(),
          };
          ordersStore.set(order.id, updated);
          return { affected: 1, raw: [updated] };
        }),
      };

      return qb;
    }),
  };

  const originalEnv = { ...process.env };

  beforeAll(async () => {
    // Test ortamına ait yapılandırma değerleri.
    Object.assign(process.env, {
      PORT: '3002',
      DB_HOST: 'localhost',
      DB_PORT: '5432',
      DB_USERNAME: 'test',
      DB_PASSWORD: 'test',
      DB_DATABASE: 'test_order_db',
      JWT_SECRET: 'integration-test-jwt-secret-key-order',
      INTERNAL_SERVICE_KEY: 'test-internal-service-key-1234',
    });

    const { AppModule } = await import('../app.module.js');
    const mockConfigService = {
      getOrThrow: jest.fn((key: string) => {
        const values: Record<string, string> = {
          DB_HOST: 'localhost',
          DB_PORT: '5432',
          DB_USERNAME: 'test',
          DB_PASSWORD: 'test',
          DB_DATABASE: 'test_order_db',
          JWT_SECRET: 'integration-test-jwt-secret-key-order',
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
      .overrideProvider(getRepositoryToken(OrderPaymentReservation))
      .useValue({})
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
    try {
      await app?.close();
    } finally {
      process.env = originalEnv;
    }
  });

  it('Auth -> Order oluşturma, listeleme, onaylama, iptal ve sahiplik kurallarını uçtan uca doğrulamalı', async () => {
    const adminId = '550e8400-e29b-41d4-a716-446655440010';
    const otherUserId = '550e8400-e29b-41d4-a716-446655440020';

    const adminToken = await jwtService.signAsync({
      sub: adminId,
      email: 'admin@example.com',
      role: 'admin',
    }, { expiresIn: 900 });

    const devToken = await jwtService.signAsync({
      sub: adminId,
      email: 'dev@example.com',
      role: 'developer',
    }, { expiresIn: 900 });

    const otherToken = await jwtService.signAsync({
      sub: otherUserId,
      email: 'other@example.com',
      role: 'admin',
    }, { expiresIn: 900 });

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

    // Yetkisiz istek sipariş durumunu değiştirmemeli.
    expect(ordersStore.get(orderId)?.status)
      .toBe(OrderStatus.PENDING);

    // Yalnızca ilk sipariş oluşturma işlemi save çağırmış olmalı.
    expect(mockOrderRepository.save).toHaveBeenCalledTimes(1);

    // Token olmadan sipariş onaylanamamalı.
    await request(app.getHttpServer())
      .patch(`/orders/${orderId}/confirm`)
      .expect(401);

    expect(ordersStore.get(orderId)?.status)
      .toBe(OrderStatus.PENDING);

    expect(mockOrderRepository.save).toHaveBeenCalledTimes(1);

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

  it('manager kendi siparişini oluşturabilmeli ve onaylayabilmeli', async () => {
    const userId = randomUUID();

    const managerToken = await jwtService.signAsync({
      sub: userId,
      email: 'manager@example.com',
      role: 'manager',
    }, { expiresIn: 900 });

    const createRes = await request(app.getHttpServer())
      .post('/orders')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({
        totalAmount: 250,
        currency: 'TRY',
      })
      .expect(201);

    const orderId = createRes.body.id as string;

    expect(createRes.body.status).toBe(OrderStatus.PENDING);

    // Manager kendi siparişini onaylayabilmeli.
    const confirmRes = await request(app.getHttpServer())
      .patch(`/orders/${orderId}/confirm`)
      .set('Authorization', `Bearer ${managerToken}`)
      .expect(200);

    expect(confirmRes.body.status)
      .toBe(OrderStatus.CONFIRMED);

    expect(ordersStore.get(orderId)?.status)
      .toBe(OrderStatus.CONFIRMED);
  });

  it.each([
    UserRole.ADMIN,
    UserRole.MANAGER,
    UserRole.DEVELOPER,
  ])('%s başka kullanıcının siparişine erişememeli', async (role) => {
    const ownerId = randomUUID();
    const otherUserId = randomUUID();

    const ownerToken = await jwtService.signAsync({
      sub: ownerId,
      email: 'owner@example.com',
      role: UserRole.ADMIN,
    }, { expiresIn: 900 });

    const otherToken = await jwtService.signAsync({
      sub: otherUserId,
      email: 'other@example.com',
      role,
    }, { expiresIn: 900 });

    // Sipariş sahibi kendi siparişini oluşturur.
    const createRes = await request(app.getHttpServer())
      .post('/orders')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        totalAmount: 250,
        currency: 'TRY',
      })
      .expect(201);

    const orderId = createRes.body.id as string;

    expect(createRes.body.userId).toBe(ownerId);

    const originalOrder = {
      ...ordersStore.get(orderId)!,
    };

    // Diğer kullanıcı yalnızca kendi siparişlerini görebilmeli.
    const listRes = await request(app.getHttpServer())
      .get('/orders')
      .set('Authorization', `Bearer ${otherToken}`)
      .expect(200);

    expect(listRes.body).toEqual([]);

    // Başkasının sipariş detayına erişememeli.
    await request(app.getHttpServer())
      .get(`/orders/${orderId}`)
      .set('Authorization', `Bearer ${otherToken}`)
      .expect(404);

    // Başkasının siparişini iptal edememeli.
    await request(app.getHttpServer())
      .patch(`/orders/${orderId}/cancel`)
      .set('Authorization', `Bearer ${otherToken}`)
      .expect(404);

    // Developer rol kontrolünden, diğer roller sahiplikten reddedilir.
    await request(app.getHttpServer())
      .patch(`/orders/${orderId}/confirm`)
      .set('Authorization', `Bearer ${otherToken}`)
      .expect(role === UserRole.DEVELOPER ? 403 : 404);

    // Yetkisiz işlemler sipariş kaydını değiştirmemeli.
    expect(ordersStore.get(orderId)).toEqual(originalOrder);

    expect(ordersStore.size).toBe(1);

    expect(mockOrderRepository.save)
      .toHaveBeenCalledTimes(1);
  });

  it('body üzerinden sipariş sahibi manipülasyonunu engellemeli', async () => {
    const userId = randomUUID();
    const otherUserId = randomUUID();

    const token = await jwtService.signAsync({
      sub: userId,
      email: 'developer@example.com',
      role: UserRole.DEVELOPER,
    }, { expiresIn: 900 });

    // Başka kullanıcı adına sipariş oluşturma girişimi.
    await request(app.getHttpServer())
      .post('/orders')
      .set('Authorization', `Bearer ${token}`)
      .send({
        totalAmount: 250,
        currency: 'TRY',
        userId: otherUserId,
      })
      .expect(400);

    expect(mockOrderRepository.create)
      .not.toHaveBeenCalled();

    expect(mockOrderRepository.save)
      .not.toHaveBeenCalled();

    expect(ordersStore.size).toBe(0);

    // Normal istekte sipariş sahibi JWT üzerinden atanmalı.
    const createRes = await request(app.getHttpServer())
      .post('/orders')
      .set('Authorization', `Bearer ${token}`)
      .send({
        totalAmount: 250,
        currency: 'TRY',
      })
      .expect(201);

    expect(createRes.body.userId).toBe(userId);

    expect(ordersStore.get(createRes.body.id)?.userId)
      .toBe(userId);
  });
});
