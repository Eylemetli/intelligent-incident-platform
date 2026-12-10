import { HttpService } from '@nestjs/axios';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import { TypeOrmHealthIndicator } from '@nestjs/terminus';
import { getRepositoryToken } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import { of, throwError } from 'rxjs';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../app.module';
import {
  OutboxEvent,
  OutboxStatus,
} from '../outbox/entities/outbox-event.entity';
import { OutboxWorker } from '../outbox/outbox.worker';
import { Payment, PaymentStatus } from './entities/payment.entity';
import { PaymentProcessResult } from './dto/process-payment.dto';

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
      update: jest.fn(() => {
        state.mode = 'update';
        return qb;
      }),
      set: jest.fn((values: Partial<OutboxEvent>) => {
        state.setValues = values;
        return qb;
      }),
      where: jest.fn((_sql: string, params: { status?: OutboxStatus }) => {
        if (params?.status) {
          state.whereStatus = params.status;
        }
        return qb;
      }),
      andWhere: jest.fn(
        (_sql: string, params: { now?: Date; timeout?: Date }) => {
          if (params?.now) state.now = params.now;
          if (params?.timeout) state.timeout = params.timeout;
          return qb;
        },
      ),
      orderBy: jest.fn(() => qb),
      take: jest.fn((n: number) => {
        state.limit = n;
        return qb;
      }),
      setLock: jest.fn(() => qb),
      setOnLocked: jest.fn(() => qb),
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
        update: jest.fn(() => qb),
        set: jest.fn((v: Partial<Payment>) => {
          state.setValues = v;
          return qb;
        }),
        where: jest.fn((_sql: string, p: { paymentId?: string }) => {
          state.paymentId = p.paymentId;
          return qb;
        }),
        andWhere: jest.fn(
          (_sql: string, p: { userId?: string; pending?: PaymentStatus }) => {
            if (p.userId) state.userId = p.userId;
            if (p.pending) state.pending = p.pending;
            return qb;
          },
        ),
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

  beforeAll(async () => {
    const mockConfigService = {
      getOrThrow: jest.fn((key: string) => {
        const values: Record<string, string> = {
          DB_HOST: 'localhost',
          DB_PORT: '5432',
          DB_USERNAME: 'test',
          DB_PASSWORD: 'test',
          DB_DATABASE: 'test_payment_db',
          JWT_SECRET: 'shared-platform-jwt-secret',
          ORDER_SERVICE_URL: 'http://order-service:3002',
          INCIDENT_SERVICE_URL: 'http://incident-service:3004',
          INTERNAL_SERVICE_KEY: 'internal-key-secret',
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

    jwtService = moduleFixture.get<JwtService>(JwtService);
    outboxWorker = moduleFixture.get<OutboxWorker>(OutboxWorker);
  });

  beforeEach(() => {
    paymentsStore.clear();
    outboxStore.clear();
    jest.clearAllMocks();
  });

  afterAll(async () => {
    await app.close();
  });

  it('Order -> Payment -> Başarısız Ödeme -> Outbox -> Incident Client akışını uçtan uca doğrulamalı', async () => {
    const userId = '550e8400-e29b-41d4-a716-446655440010';
    const orderId = '550e8400-e29b-41d4-a716-446655440020';

    const adminToken = await jwtService.signAsync({
      sub: userId,
      email: 'admin@example.com',
      role: 'admin',
    });

    const devToken = await jwtService.signAsync({
      sub: userId,
      email: 'dev@example.com',
      role: 'developer',
    });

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
    expect(outboxStore.size).toBe(1);

    const [outboxEvent] = Array.from(outboxStore.values());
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
        headers: { 'X-Service-Key': 'internal-key-secret' },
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
});
