import { HttpService } from '@nestjs/axios';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import { TypeOrmHealthIndicator } from '@nestjs/terminus';
import { getRepositoryToken } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import { of, throwError } from 'rxjs';
import request from 'supertest';
import { DataSource } from 'typeorm';
import {
  OutboxEvent,
  OutboxStatus,
} from '../outbox/entities/outbox-event.entity';
import { OutboxWorker } from '../outbox/outbox.worker';
import { Payment, PaymentStatus } from './entities/payment.entity';
import { PaymentProcessResult } from './dto/process-payment.dto';
import { UserRole } from '../auth/enums/user-role.enum';
import { AxiosError, AxiosHeaders } from 'axios';

describe('Payment Service HTTP & Outbox Integration', () => {
  let app: INestApplication;
  let jwtService: JwtService;
  let outboxWorker: OutboxWorker;

  const paymentsStore = new Map<string, Payment>();
  const outboxStore = new Map<string, OutboxEvent>();

  const mockHttpService = {
    get: jest.fn(),
    post: jest.fn(),
  };

  const makeOutboxQueryBuilder = () => {
    const state: {
      mode: 'select' | 'update';
      setValues?: Partial<OutboxEvent>;
      whereStatus?: OutboxStatus;
      now?: Date;
      timeout?: Date;
      limit?: number;
    } = { mode: 'select' };

    const qb = {
      update: jest.fn(function (this: unknown) {
        state.mode = 'update';
        return this;
      }),

      set: jest.fn(function (this: unknown, values: Partial<OutboxEvent>) {
        state.setValues = values;
        return this;
      }),

      where: jest.fn(function (
        this: unknown,
        _sql: string,
        params: { status?: OutboxStatus }
      ) {
        if (params?.status) {
          state.whereStatus = params.status;
        }
        return this;
      }),

      andWhere: jest.fn(function (
        this: unknown,
        _sql: string,
        params: { now?: Date; timeout?: Date }
      ) {
        if (params?.now) state.now = params.now;
        if (params?.timeout) state.timeout = params.timeout;
        return this;
      }),

      orderBy: jest.fn().mockReturnThis(),

      take: jest.fn(function (this: unknown, n: number) {
        state.limit = n;
        return this;
      }),

      setLock: jest.fn().mockReturnThis(),

      setOnLocked: jest.fn().mockReturnThis(),
      getMany: jest.fn(async () => {
        const now = state.now ?? new Date();
        return Array.from(outboxStore.values())
          .filter(
            (e) =>
              e.status === (state.whereStatus ?? OutboxStatus.PENDING) &&
              e.nextAttemptAt <= now,
          )
          .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
          .slice(0, state.limit ?? 5);
      }),
      execute: jest.fn(async () => {
        let affected = 0;
        if (state.mode === 'update' && state.setValues && state.timeout) {
          for (const item of outboxStore.values()) {
            if (
              item.status === state.whereStatus &&
              item.lockedAt &&
              item.lockedAt <= state.timeout
            ) {
              Object.assign(item, state.setValues);
              affected += 1;
            }
          }
        }
        return { affected };
      }),
    };

    return qb;
  };

  const mockPaymentRepository = {
    find: jest.fn(async ({ where }: { where: { userId: string } }) =>
      Array.from(paymentsStore.values())
        .filter((p) => p.userId === where.userId)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()),
    ),
    findOne: jest.fn(
      async ({ where }: { where: { orderId?: string; id?: string; userId?: string } }) => {
        for (const p of paymentsStore.values()) {
          if (where.orderId && p.orderId === where.orderId) return p;
          if (where.id && p.id === where.id && (!where.userId || p.userId === where.userId)) {
            return p;
          }
        }
        return null;
      },
    ),
    create: jest.fn((data: Partial<Payment>) => ({
      id: randomUUID(),
      createdAt: new Date(),
      updatedAt: new Date(),
      ...data,
    })),
    save: jest.fn(async (payment: Payment) => {
      paymentsStore.set(payment.id, { ...payment, updatedAt: new Date() });
      return paymentsStore.get(payment.id);
    }),
    createQueryBuilder: jest.fn(() => {
      let setValues: Record<string, unknown> = {};
      const params: Record<string, unknown> = {};
      const qb: Record<string, jest.Mock> = {
        update: jest.fn().mockReturnThis(),
        set: jest.fn((v: Record<string, unknown>) => {
          setValues = v;
          return qb;
        }),
        where: jest.fn((_sql: string, p: Record<string, unknown>) => {
          Object.assign(params, p);
          return qb;
        }),
        andWhere: jest.fn((_sql: string, p: Record<string, unknown>) => {
          Object.assign(params, p);
          return qb;
        }),
        returning: jest.fn().mockReturnThis(),
        execute: jest.fn(async () => {
          const p = paymentsStore.get(params.paymentId as string);
          if (!p || p.userId !== params.userId || p.status !== PaymentStatus.PENDING) {
            return { affected: 0, raw: [] };
          }
          const updated = { ...p, ...setValues, updatedAt: new Date() } as Payment;
          paymentsStore.set(p.id, updated);
          return { affected: 1, raw: [updated] };
        }),
      };
      return qb;
    }),
  };

  const mockOutboxRepository = {
    createQueryBuilder: jest.fn(() => makeOutboxQueryBuilder()),
    count: jest.fn(
      async ({ where }: { where: { status: OutboxStatus } }) =>
        Array.from(outboxStore.values()).filter((e) => e.status === where.status)
          .length,
    ),
    update: jest.fn(
      async (
        criteria: { id: string; status: OutboxStatus; lockedBy: string },
        partial: Partial<OutboxEvent>,
      ) => {
        const existing = outboxStore.get(criteria.id);
        if (
          !existing ||
          existing.status !== criteria.status ||
          existing.lockedBy !== criteria.lockedBy
        ) {
          return { affected: 0 };
        }
        Object.assign(existing, partial);
        return { affected: 1 };
      },
    ),
  };

  const mockManager = {
    createQueryBuilder: jest.fn(() => {
      const state: {
        setValues?: Partial<Payment>;
        paymentId?: string;
        userId?: string;
        pending?: PaymentStatus;
      } = {};
      const qb = {
        update: jest.fn().mockReturnThis(),

        set: jest.fn(function (
          this: unknown,
          v: Partial<Payment>
        ) {
          state.setValues = v;
          return this;
        }),

        where: jest.fn(function (
          this: unknown,
          _sql: string,
          p: { paymentId?: string }
        ) {
          state.paymentId = p.paymentId;
          return this;
        }),

        andWhere: jest.fn(function (
          this: unknown,
          _sql: string,
          p: { userId?: string; pending?: PaymentStatus }
        ) {
          if (p.userId) state.userId = p.userId;
          if (p.pending) state.pending = p.pending;
          return this;
        }),
        execute: jest.fn(async () => {
          const payment = state.paymentId
            ? paymentsStore.get(state.paymentId)
            : undefined;
          if (
            !payment ||
            payment.userId !== state.userId ||
            payment.status !== state.pending
          ) {
            return { affected: 0 };
          }
          Object.assign(payment, state.setValues, { updatedAt: new Date() });
          return { affected: 1 };
        }),
      };
      return qb;
    }),
    findOne: jest.fn(
      async (_entity: unknown, { where }: { where: { id: string; userId: string } }) => {
        const payment = paymentsStore.get(where.id);
        if (!payment || payment.userId !== where.userId) return null;
        return { ...payment };
      },
    ),
    create: jest.fn((_entity: unknown, data: Partial<OutboxEvent>) => ({
      id: randomUUID(),
      createdAt: new Date(),
      lockedAt: null,
      lockedBy: null,
      ...data,
    })),
    save: jest.fn(async (_entity: unknown, data: OutboxEvent | OutboxEvent[]) => {
      const items = Array.isArray(data) ? data : [data];
      for (const item of items) {
        outboxStore.set(item.id, item);
      }
      return data;
    }),
    getRepository: jest.fn(() => mockOutboxRepository),
  };

  const mockDataSource = {
    isInitialized: true,
    destroy: jest.fn(),
    transaction: jest.fn(
      async (callback: (manager: typeof mockManager) => Promise<unknown>) => {
        const paymentsSnapshot = new Map(
          Array.from(paymentsStore.entries()).map(([k, v]) => [k, { ...v }]),
        );
        const outboxSnapshot = new Map(
          Array.from(outboxStore.entries()).map(([k, v]) => [k, { ...v }]),
        );
        try {
          return await callback(mockManager);
        } catch (err) {
          paymentsStore.clear();
          paymentsSnapshot.forEach((v, k) => paymentsStore.set(k, v));
          outboxStore.clear();
          outboxSnapshot.forEach((v, k) => outboxStore.set(k, v));
          throw err;
        }
      },
    ),
  };
  const originalEnv = { ...process.env };

  beforeAll(async () => {
    // Test ortamına ait environment değerleri
    Object.assign(process.env, {
      PORT: '3003',
      DB_HOST: 'localhost',
      DB_PORT: '5432',
      DB_USERNAME: 'test',
      DB_PASSWORD: 'test',
      DB_DATABASE: 'test_payment_db',
      JWT_SECRET: 'shared-platform-jwt-secret-test-only',
      ORDER_SERVICE_URL: 'http://order-service:3002',
      INCIDENT_SERVICE_URL: 'http://incident-service:3004',
      INTERNAL_SERVICE_KEY: 'b'.repeat(32),
    });

    // Environment hazırlandıktan sonra AppModule yüklenir
    const { AppModule } = await import('../app.module.js');

    const mockConfigService = {
      getOrThrow: jest.fn((key: string) => {
        const values: Record<string, string> = {
          DB_HOST: 'localhost',
          DB_PORT: '5432',
          DB_USERNAME: 'test',
          DB_PASSWORD: 'test',
          DB_DATABASE: 'test_payment_db',
          JWT_SECRET: 'shared-platform-jwt-secret-test-only',
          ORDER_SERVICE_URL: 'http://order-service:3002',
          INCIDENT_SERVICE_URL: 'http://incident-service:3004',
          INTERNAL_SERVICE_KEY: 'b'.repeat(32),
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
      .useValue(mockDataSource)
      .overrideProvider(getRepositoryToken(Payment))
      .useValue(mockPaymentRepository)
      .overrideProvider(getRepositoryToken(OutboxEvent))
      .useValue(mockOutboxRepository)
      .overrideProvider(HttpService)
      .useValue(mockHttpService)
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
    app.get(SchedulerRegistry).getCronJobs().forEach((job) => job.stop());

    jwtService = moduleFixture.get<JwtService>(JwtService);
    outboxWorker = moduleFixture.get<OutboxWorker>(OutboxWorker);
  });

  beforeEach(() => {
    paymentsStore.clear();
    outboxStore.clear();
    jest.clearAllMocks();
    mockHttpService.post.mockImplementation((url: string, body?: { paymentId?: string; userId?: string }) => {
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
    });
  });

  afterAll(async () => {
    try {
      await app?.close();
    } finally {
      // Test öncesindeki environment değerlerini geri yükle
      process.env = originalEnv;
    }
  });

  it('Order -> Payment -> Başarısız Ödeme -> Outbox -> Incident Client akışını uçtan uca doğrulamalı', async () => {
    const userId = '550e8400-e29b-41d4-a716-446655440010';
    const orderId = '550e8400-e29b-41d4-a716-446655440020';

    const adminToken = await jwtService.signAsync({
      sub: userId,
      email: 'admin@example.com',
      role: 'admin',
    }, { expiresIn: 900 });

    const devToken = await jwtService.signAsync({
      sub: userId,
      email: 'dev@example.com',
      role: 'developer',
    }, { expiresIn: 900 });

    // Token olmadan 401 dönmeli.
    await request(app.getHttpServer())
      .post('/payments')
      .send({ orderId, amount: 150, currency: 'TRY' })
      .expect(401);

    mockHttpService.get.mockReturnValue(
      of({
        data: {
          id: orderId,
          userId,
          totalAmount: '150.00',
          currency: 'TRY',
          status: 'confirmed',
        },
        status: 200,
      }),
    );

    const createRes = await request(app.getHttpServer())
      .post('/payments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ orderId, amount: 150, currency: 'try' })
      .expect(201);

    const paymentId = createRes.body.id as string;
    expect(createRes.body.status).toBe(PaymentStatus.PENDING);

    // Developer rolü process yapamamalı (403).
    await request(app.getHttpServer())
      .patch(`/payments/${paymentId}/process`)
      .set('Authorization', `Bearer ${devToken}`)
      .send({ result: PaymentProcessResult.SUCCESS })
      .expect(403);

    // Yetkisiz istek ödeme durumunu değiştirmemeli.
    expect(paymentsStore.get(paymentId)?.status)
      .toBe(PaymentStatus.PENDING);

    expect(outboxStore.size).toBe(0);
    expect(mockDataSource.transaction).not.toHaveBeenCalled();

    // Token olmadan ödeme simülasyonu yapılamamalı.
    await request(app.getHttpServer())
      .patch(`/payments/${paymentId}/process`)
      .send({ result: PaymentProcessResult.SUCCESS })
      .expect(401);

    expect(paymentsStore.get(paymentId)?.status)
      .toBe(PaymentStatus.PENDING);

    expect(outboxStore.size).toBe(0);

    // Admin başarısız sonuçlandırdığında atomik outbox kaydı oluşmalı.
    const processRes = await request(app.getHttpServer())
      .patch(`/payments/${paymentId}/process`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        result: PaymentProcessResult.FAILED,
        failureReason: 'Banka yanıt vermedi',
      })
      .expect(200);

    expect(processRes.body.status).toBe(PaymentStatus.FAILED);
    expect(outboxStore.size).toBe(2);

    const outboxEvent = Array.from(outboxStore.values()).find(
      (e) => e.eventType === 'payment.failed',
    )!;
    expect(outboxEvent.status).toBe(OutboxStatus.PENDING);
    expect(outboxEvent.aggregateId).toBe(paymentId);

    // İlk gönderimde Incident Service erişilemez -> retry planlanmalı.
    mockHttpService.post.mockReturnValueOnce(
      throwError(() => new Error('Incident Service unavailable')),
    );
    await outboxWorker.processPendingEvents();

    expect(outboxEvent.status).toBe(OutboxStatus.PENDING);
    expect(outboxEvent.attempts).toBe(1);
    expect(outboxEvent.nextAttemptAt.getTime()).toBeGreaterThan(Date.now());

    // nextAttemptAt geldiğinde başarılı gönderimle SENT olmalı.
    outboxEvent.nextAttemptAt = new Date(Date.now() - 1000);
    mockHttpService.post.mockReturnValueOnce(
      of({ data: { id: 'incident-1' }, status: 201 }),
    );
    await outboxWorker.processPendingEvents();

    expect(outboxEvent.status).toBe(OutboxStatus.SENT);
    expect(outboxEvent.sentAt).toBeInstanceOf(Date);
    expect(mockHttpService.post).toHaveBeenLastCalledWith(
      'http://incident-service:3004/incidents/internal',
      expect.objectContaining({
        eventId: outboxEvent.id,
        errorCode: 'PAYMENT_FAILED',
      }),
      expect.objectContaining({
        headers: { 'X-Service-Key': 'b'.repeat(32) },
      }),
    );

    // Health ve Prometheus metrics doğrulaması.
    await request(app.getHttpServer()).get('/health/live').expect(200);
    await request(app.getHttpServer()).get('/health/ready').expect(200);
    const metricsRes = await request(app.getHttpServer())
      .get('/metrics')
      .expect(200);
    expect(metricsRes.text).toContain('outbox_events_sent_total');
  });

  it('developer ödeme oluşturabilmeli ve manager kendi ödemesini sonuçlandırabilmeli', async () => {
    const userId = randomUUID();
    const orderId = randomUUID();

    const developerToken = await jwtService.signAsync({
      sub: userId,
      email: 'developer@example.com',
      role: 'developer',
    }, { expiresIn: 900 });

    const managerToken = await jwtService.signAsync({
      sub: userId,
      email: 'manager@example.com',
      role: 'manager',
    }, { expiresIn: 900 });

    mockHttpService.get.mockReturnValue(
      of({
        data: {
          id: orderId,
          userId,
          totalAmount: '200.00',
          currency: 'TRY',
          status: 'confirmed',
        },
        status: 200,
      }),
    );

    // Ödeme oluşturmak için ek rol kısıtlaması yok.
    const createRes = await request(app.getHttpServer())
      .post('/payments')
      .set('Authorization', `Bearer ${developerToken}`)
      .send({
        orderId,
        amount: 200,
        currency: 'TRY',
      })
      .expect(201);

    const paymentId = createRes.body.id as string;

    expect(createRes.body.status).toBe(PaymentStatus.PENDING);

    // Manager rolü ödeme simülasyonu yapabilmeli.
    const processRes = await request(app.getHttpServer())
      .patch(`/payments/${paymentId}/process`)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({
        result: PaymentProcessResult.SUCCESS,
      })
      .expect(200);

    expect(processRes.body.status).toBe(PaymentStatus.SUCCESS);

    expect(paymentsStore.get(paymentId)?.status)
      .toBe(PaymentStatus.SUCCESS);

    // Başarılı ödeme için payment.succeeded outbox kaydı oluşmalı.
    expect(outboxStore.size).toBe(1);
    const [succeededEvent] = Array.from(outboxStore.values());
    expect(succeededEvent.eventType).toBe('payment.succeeded');
  });

  it.each(Object.values(UserRole))(
    '%s başka kullanıcıya ait sipariş için ödeme oluşturamamalı',
    async (role) => {
      const ownerId = randomUUID();
      const otherUserId = randomUUID();
      const orderId = randomUUID();

      const token = await jwtService.signAsync({
        sub: otherUserId,
        email: 'other@example.com',
        role,
      }, { expiresIn: 900 });

      // Order Service farklı kullanıcıya ait sipariş döndürüyor.
      mockHttpService.get.mockReturnValueOnce(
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

      const res = await request(app.getHttpServer())
        .post('/payments')
        .set('Authorization', `Bearer ${token}`)
        .send({
          orderId,
          amount: 250,
          currency: 'TRY',
        })
        .expect(404);

      expect(res.body.message).toBe('Sipariş bulunamadı');

      expect(mockPaymentRepository.create)
        .not.toHaveBeenCalled();

      expect(mockPaymentRepository.save)
        .not.toHaveBeenCalled();

      expect(paymentsStore.size).toBe(0);
      expect(outboxStore.size).toBe(0);
      expect(mockHttpService.post).not.toHaveBeenCalled();
    },);
  it.each(Object.values(UserRole))(
    '%s başka kullanıcının mevcut ödemesine erişememeli ve işleyememeli',
    async (role) => {
      const ownerId = randomUUID();
      const otherUserId = randomUUID();
      const orderId = randomUUID();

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

      mockHttpService.get.mockReturnValueOnce(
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

      // Gerçek ödeme sahibi ödeme oluşturur.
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

      expect(createRes.body.userId).toBe(ownerId);

      const originalPayment = {
        ...paymentsStore.get(paymentId)!,
      };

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

      // Hem başarılı hem başarısız ödeme işlemleri engellenmeli.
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

      // Yetkisiz işlemler ödeme kaydını değiştirmemeli.
      expect(paymentsStore.get(paymentId))
        .toEqual(originalPayment);

      expect(paymentsStore.size).toBe(1);
      expect(outboxStore.size).toBe(0);

      expect(mockPaymentRepository.save)
        .toHaveBeenCalledTimes(1);

      expect(mockManager.create).not.toHaveBeenCalled();
      expect(mockManager.save).not.toHaveBeenCalled();

      expect(mockHttpService.post).not.toHaveBeenCalled();

      // Mevcut ödeme kontrolünde Order Service tekrar çağrılmamalı.
      expect(mockHttpService.get).toHaveBeenCalledTimes(1);
    },);
  it('body üzerinden ödeme sahibi manipülasyonunu engellemeli', async () => {
    const userId = randomUUID();
    const otherUserId = randomUUID();
    const orderId = randomUUID();

    const token = await jwtService.signAsync({
      sub: userId,
      email: 'admin@example.com',
      role: UserRole.ADMIN,
    }, { expiresIn: 900 });

    // Başka kullanıcı adına ödeme oluşturma girişimi.
    await request(app.getHttpServer())
      .post('/payments')
      .set('Authorization', `Bearer ${token}`)
      .send({
        orderId,
        amount: 250,
        currency: 'TRY',
        userId: otherUserId,
      })
      .expect(400);

    expect(paymentsStore.size).toBe(0);
    expect(mockHttpService.get).not.toHaveBeenCalled();
    expect(mockPaymentRepository.create).not.toHaveBeenCalled();
    expect(mockPaymentRepository.save).not.toHaveBeenCalled();

    mockHttpService.get.mockReturnValueOnce(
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

    // Normal ödeme oluşturma isteği başarılı olmalı.
    const createRes = await request(app.getHttpServer())
      .post('/payments')
      .set('Authorization', `Bearer ${token}`)
      .send({
        orderId,
        amount: 250,
        currency: 'TRY',
      })
      .expect(201);

    const paymentId = createRes.body.id as string;

    expect(createRes.body.userId).toBe(userId);

    const originalPayment = {
      ...paymentsStore.get(paymentId)!,
    };

    // Ödeme işleme sırasında userId gönderilmesi de engellenmeli.
    await request(app.getHttpServer())
      .patch(`/payments/${paymentId}/process`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        result: PaymentProcessResult.FAILED,
        failureReason: 'Manipülasyon testi',
        userId: otherUserId,
      })
      .expect(400);

    expect(paymentsStore.get(paymentId))
      .toEqual(originalPayment);

    expect(mockDataSource.transaction)
      .not.toHaveBeenCalled();

    expect(outboxStore.size).toBe(0);
    expect(mockHttpService.post).not.toHaveBeenCalled();
  });
  it('Order Service 404 döndürdüğünde ödeme oluşturmamalı', async () => {
    const userId = randomUUID();
    const orderId = randomUUID();

    const token = await jwtService.signAsync({
      sub: userId,
      email: 'admin@example.com',
      role: UserRole.ADMIN,
    }, { expiresIn: 900 });

    const error = new AxiosError(
      'Not Found',
      'ERR_BAD_RESPONSE',
      { headers: new AxiosHeaders() },
      {},
      {
        data: {},
        status: 404,
        statusText: 'Not Found',
        headers: {},
        config: {
          headers: new AxiosHeaders(),
        },
      },
    );

    mockHttpService.get.mockReturnValueOnce(
      throwError(() => error),
    );

    const res = await request(app.getHttpServer())
      .post('/payments')
      .set('Authorization', `Bearer ${token}`)
      .send({
        orderId,
        amount: 250,
        currency: 'TRY',
      })
      .expect(404);

    // Mevcut ödeme başka kullanıcıya ait olduğunda da aynı mesaj dönüyor.
    expect(res.body.message).toBe('Sipariş bulunamadı');

    // Kullanıcının JWT token'ı Order Service'e iletilmeli.
    expect(mockHttpService.get).toHaveBeenCalledWith(
      `http://order-service:3002/orders/${orderId}`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
        },
        timeout: 5000,
      },
    );

    expect(mockPaymentRepository.create).not.toHaveBeenCalled();
    expect(mockPaymentRepository.save).not.toHaveBeenCalled();

    expect(paymentsStore.size).toBe(0);
    expect(outboxStore.size).toBe(0);
    expect(mockHttpService.post).not.toHaveBeenCalled();
  });

  it('GET /payments ve GET /payments/:id sahiplik, UUID ve kimlik doğrulama kurallarını uygulamalı', async () => {
    const ownerId = '33333333-3333-4333-8333-333333333333';
    const otherId = '44444444-4444-4444-8444-444444444444';
    const orderId = '55555555-5555-4555-8555-555555555555';

    const ownerToken = await jwtService.signAsync(
      {
        sub: ownerId,
        email: 'owner@example.com',
        role: UserRole.DEVELOPER,
      },
      { expiresIn: 900 },
    );
    const otherToken = await jwtService.signAsync(
      {
        sub: otherId,
        email: 'other@example.com',
        role: UserRole.ADMIN,
      },
      { expiresIn: 900 },
    );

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

    const created = await request(app.getHttpServer())
      .post('/payments')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ orderId, amount: 250, currency: 'TRY' })
      .expect(201);

    const paymentId = created.body.id as string;

    // Sahip listeleyebilir ve detayı görebilir
    const listRes = await request(app.getHttpServer())
      .get('/payments')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(listRes.body).toHaveLength(1);
    expect(listRes.body[0].id).toBe(paymentId);

    const detailRes = await request(app.getHttpServer())
      .get(`/payments/${paymentId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(detailRes.body.id).toBe(paymentId);

    // Başka kullanıcı (admin dahil) göremez
    const otherList = await request(app.getHttpServer())
      .get('/payments')
      .set('Authorization', `Bearer ${otherToken}`)
      .expect(200);
    expect(otherList.body).toEqual([]);

    await request(app.getHttpServer())
      .get(`/payments/${paymentId}`)
      .set('Authorization', `Bearer ${otherToken}`)
      .expect(404);

    // Geçersiz UUID 400, oturumsuz 401
    await request(app.getHttpServer())
      .get('/payments/not-a-uuid')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(400);

    await request(app.getHttpServer()).get('/payments').expect(401);
  });
});
