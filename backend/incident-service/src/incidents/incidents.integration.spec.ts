import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import { TypeOrmHealthIndicator } from '@nestjs/terminus';
import { getRepositoryToken } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import request from 'supertest';
import { DataSource } from 'typeorm';
import {
  Incident,
  IncidentSeverity,
  IncidentSource,
  IncidentStatus,
} from './entities/incident.entity';
import { MonitoringAlertStatus } from './enums/monitoring-alert-status.enum';
import { RemediationAttempt } from './entities/remediation-attempt.entity';
import { NotificationDelivery } from '../notifications/entities/notification-delivery.entity';
import { NotificationChannel } from '../notifications/enums/notification-channel.enum';
import { NotificationEventType } from '../notifications/enums/notification-event-type.enum';
import { NotificationStatus } from '../notifications/enums/notification-status.enum';
import { UserRole } from '../auth/enums/user-role.enum';

describe('Incident Service HTTP & Notification Queue Integration', () => {
  let app: INestApplication;
  let jwtService: JwtService;

  const incidentsStore = new Map<string, Incident>();
  const deliveriesStore = new Map<string, NotificationDelivery>();
  const internalKey = 'b'.repeat(32);

  const makeIncidentQueryBuilder = () => {
    const state: {
      setValues?: Partial<Incident>;
      id?: string;
      notStatus?: IncidentStatus;
    } = {};
    const qb = {
      update: jest.fn().mockReturnThis(),

      set: jest.fn(function (this: unknown, v: Partial<Incident>) {
        state.setValues = v;
        return this;
      }),

      where: jest.fn(function (
        this: unknown,
        _sql: string,
        p: { id?: string }
      ) {
        state.id = p.id;
        return this;
      }),

      andWhere: jest.fn(function (
        this: unknown,
        _sql: string,
        p: { status?: IncidentStatus }
      ) {
        state.notStatus = p.status;
        return this;
      }),
      execute: jest.fn(async () => {
        const inc = state.id ? incidentsStore.get(state.id) : undefined;
        if (!inc || inc.status === state.notStatus) {
          return { affected: 0 };
        }
        Object.assign(inc, state.setValues, { updatedAt: new Date() });
        return { affected: 1 };
      }),
    };
    return qb;
  };

  const mockIncidentRepository = {
    findOne: jest.fn(
      async ({
        where,
      }: {
        where: {
          id?: string;
          eventId?: string;
          alertFingerprint?: string;
          alertStartsAt?: Date;
          source?: IncidentSource;
        };
      }) => {
        for (const inc of incidentsStore.values()) {
          if (where.id && inc.id === where.id) return { ...inc };
          if (where.eventId && inc.eventId === where.eventId) return { ...inc };
          if (
            where.alertFingerprint &&
            where.alertStartsAt &&
            inc.alertFingerprint === where.alertFingerprint &&
            inc.alertStartsAt?.getTime() === where.alertStartsAt.getTime() &&
            (!where.source || inc.source === where.source)
          ) {
            return { ...inc };
          }
        }
        return null;
      },
    ),
    find: jest.fn(async (opts?: { where?: { id?: { _value?: string[] } } }) => {
      const items = Array.from(incidentsStore.values());
      const ids = opts?.where?.id?._value;
      if (Array.isArray(ids)) {
        return items.filter((i) => ids.includes(i.id));
      }
      return items.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    }),
    create: jest.fn((data: Partial<Incident>) => ({
      id: randomUUID(),
      createdAt: new Date(),
      updatedAt: new Date(),
      ...data,
    })),
    save: jest.fn(async (inc: Incident) => {
      incidentsStore.set(inc.id, { ...inc, updatedAt: new Date() });
      return incidentsStore.get(inc.id);
    }),
    createQueryBuilder: jest.fn(() => makeIncidentQueryBuilder()),
  };

  const makeDeliveryQueryBuilder = () => {
    const state: {
      mode: 'select' | 'insert' | 'update';
      insertValues?: Array<Partial<NotificationDelivery>>;
      setValues?: Partial<NotificationDelivery>;
      id?: string;
      status?: NotificationStatus;
      lockedBy?: string;
      expiredBefore?: Date;
      statuses?: NotificationStatus[];
      maxAttempts?: number;
      limit?: number;
    } = { mode: 'select' };

    const qb = {
      insert: jest.fn(function (this: unknown) {
        state.mode = 'insert';
        return this;
      }),

      into: jest.fn().mockReturnThis(),

      values: jest.fn(function (
        this: unknown,
        vals: Array<Partial<NotificationDelivery>>
      ) {
        state.insertValues = vals;
        return this;
      }),

      orIgnore: jest.fn().mockReturnThis(),

      update: jest.fn(function (this: unknown) {
        state.mode = 'update';
        return this;
      }),

      set: jest.fn(function (
        this: unknown,
        vals: Partial<NotificationDelivery>
      ) {
        state.setValues = vals;
        return this;
      }),

      where: jest.fn(function (
        this: unknown,
        _sql: string,
        p: { id?: string; statuses?: NotificationStatus[] }
      ) {
        if (p?.id) state.id = p.id;
        if (p?.statuses) state.statuses = p.statuses;
        return this;
      }),

      andWhere: jest.fn(function (
        this: unknown,
        _sql: string,
        p?: {
          maxAttempts?: number;
          status?: NotificationStatus;
          lockId?: string;
          expiredBefore?: Date;
        }
      ) {
        if (p?.maxAttempts !== undefined) state.maxAttempts = p.maxAttempts;
        if (p?.status) state.status = p.status;
        if (p?.lockId) state.lockedBy = p.lockId;
        if (p?.expiredBefore) state.expiredBefore = p.expiredBefore;
        return this;
      }),

      orderBy: jest.fn().mockReturnThis(),

      addOrderBy: jest.fn().mockReturnThis(),

      take: jest.fn(function (this: unknown, n: number) {
        state.limit = n;
        return this;
      }),

      setLock: jest.fn().mockReturnThis(),

      setOnLocked: jest.fn().mockReturnThis(),
      getMany: jest.fn(async () => {
        const now = new Date();
        return Array.from(deliveriesStore.values())
          .filter((d) => {
            if (state.statuses && !state.statuses.includes(d.status)) {
              return false;
            }
            if (d.nextAttemptAt > now) return false;
            if (state.maxAttempts !== undefined && d.attempts >= state.maxAttempts) {
              return false;
            }
            // Açılış bildirimi bitmeden aynı kanalın çözüm bildirimini alma.
            if (d.eventType === NotificationEventType.RESOLVED) {
              const blockingOpened = Array.from(deliveriesStore.values()).some(
                (o) =>
                  o.incidentId === d.incidentId &&
                  o.channel === d.channel &&
                  o.eventType === NotificationEventType.OPENED &&
                  (o.status === NotificationStatus.PENDING ||
                    o.status === NotificationStatus.PROCESSING ||
                    (o.status === NotificationStatus.FAILED &&
                      o.attempts < (state.maxAttempts ?? 5))),
              );
              if (blockingOpened) return false;
            }
            return true;
          })
          .sort((a, b) => a.nextAttemptAt.getTime() - b.nextAttemptAt.getTime())
          .slice(0, state.limit ?? 5);
      }),
      execute: jest.fn(async () => {
        if (state.mode === 'insert' && state.insertValues) {
          for (const item of state.insertValues) {
            const exists = Array.from(deliveriesStore.values()).some(
              (d) =>
                d.incidentId === item.incidentId &&
                d.eventType === item.eventType &&
                d.channel === item.channel,
            );
            if (!exists) {
              const id = randomUUID();
              deliveriesStore.set(id, {
                id,
                incidentId: item.incidentId!,
                eventType: item.eventType!,
                channel: item.channel!,
                status: item.status ?? NotificationStatus.PENDING,
                attempts: item.attempts ?? 0,
                lastError: null,
                nextAttemptAt: new Date(),
                lockedAt: null,
                lockedBy: null,
                createdAt: new Date(),
                updatedAt: new Date(),
                sentAt: null,
              } as NotificationDelivery);
            }
          }
          return { affected: state.insertValues.length };
        }

        if (state.mode === 'update' && state.id && state.setValues) {
          const existing = deliveriesStore.get(state.id);
          if (
            !existing ||
            existing.status !== state.status ||
            existing.lockedBy !== state.lockedBy ||
            !existing.lockedAt ||
            (state.expiredBefore && existing.lockedAt <= state.expiredBefore)
          ) {
            return { affected: 0 };
          }
          Object.assign(existing, state.setValues, { updatedAt: new Date() });
          return { affected: 1 };
        }
        return { affected: 0 };
      }),
    };
    return qb;
  };

  const mockDeliveryRepository = {
    createQueryBuilder: jest.fn(() => makeDeliveryQueryBuilder()),
    find: jest.fn(
      async ({
        where,
      }: {
        where: { incidentId: string; eventType: NotificationEventType };
      }) =>
        Array.from(deliveriesStore.values()).filter(
          (d) =>
            d.incidentId === where.incidentId &&
            d.eventType === where.eventType,
        ),
    ),
    findOne: jest.fn(
      async ({
        where,
      }: {
        where: {
          id: string;
          status: NotificationStatus;
          lockedBy: string;
        };
      }) => {
        const d = deliveriesStore.get(where.id);
        if (!d || d.status !== where.status || d.lockedBy !== where.lockedBy) {
          return null;
        }
        return { ...d };
      },
    ),
    save: jest.fn(
      async (items: NotificationDelivery | NotificationDelivery[]) => {
        const list = Array.isArray(items) ? items : [items];
        for (const item of list) {
          deliveriesStore.set(item.id, item);
        }
        return items;
      },
    ),
    update: jest.fn(
      async (
        where: {
          id?: string;
          status: NotificationStatus;
          lockedBy?: string;
          lockedAt?: { _value?: Date };
        },
        set: Partial<NotificationDelivery>,
      ) => {
        if (where.id) {
          const d = deliveriesStore.get(where.id);
          if (
            !d ||
            d.status !== where.status ||
            (where.lockedBy && d.lockedBy !== where.lockedBy)
          ) {
            return { affected: 0 };
          }
          Object.assign(d, set, { updatedAt: new Date() });
          return { affected: 1 };
        }

        // recoverExpiredLocks()
        let affected = 0;
        const threshold = where.lockedAt?._value;
        for (const d of deliveriesStore.values()) {
          if (
            d.status === where.status &&
            d.lockedAt &&
            (!threshold || d.lockedAt <= threshold)
          ) {
            Object.assign(d, set, { updatedAt: new Date() });
            affected += 1;
          }
        }
        return { affected };
      },
    ),
  };

  const mockManager = {
    getRepository: jest.fn((entity: unknown) =>
      entity === Incident ? mockIncidentRepository : mockDeliveryRepository,
    ),
  };

  const mockDataSource = {
    isInitialized: true,
    destroy: jest.fn(),
    getRepository: jest.fn((entity: unknown) =>
      entity === Incident ? mockIncidentRepository : mockDeliveryRepository,
    ),
    transaction: jest.fn(
      async (cb: (manager: typeof mockManager) => Promise<unknown>) =>
        cb(mockManager),
    ),
  };

  const originalEnv = { ...process.env };

  beforeAll(async () => {
    // Test ortamına ait yapılandırma değerleri
    Object.assign(process.env, {
      PORT: '3004',
      DB_HOST: 'localhost',
      DB_PORT: '5432',
      DB_USERNAME: 'test',
      DB_PASSWORD: 'test',
      DB_DATABASE: 'test_incident_db',
      JWT_SECRET: 'shared-platform-jwt-secret-test-only',
      INTERNAL_SERVICE_KEY: internalKey,
    });

    // Joi doğrulamasından önce environment hazır olmalı
    const { AppModule } = await import('../app.module.js');

    const mockConfigService = {
      getOrThrow: jest.fn((key: string) => {
        const values: Record<string, string> = {
          DB_HOST: 'localhost',
          DB_PORT: '5432',
          DB_USERNAME: 'test',
          DB_PASSWORD: 'test',
          DB_DATABASE: 'test_incident_db',
          JWT_SECRET: 'shared-platform-jwt-secret-test-only',
          INTERNAL_SERVICE_KEY: internalKey,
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
      .overrideProvider(getRepositoryToken(Incident))
      .useValue(mockIncidentRepository)
      .overrideProvider(getRepositoryToken(RemediationAttempt))
      .useValue({})
      .overrideProvider(getRepositoryToken(NotificationDelivery))
      .useValue(mockDeliveryRepository)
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
    incidentsStore.clear();
    deliveriesStore.clear();
    jest.clearAllMocks();
  });

  afterAll(async () => {
    try {
      await app?.close();
    } finally {
      // Test öncesindeki environment değerlerini geri yükle
      process.env = originalEnv;
    }
  });

  it('Monitoring Alert (Firing -> Resolved) ve Notification (Claim -> Renew -> Failed/Sent) akışını uçtan uca doğrulamalı', async () => {
    const adminToken = await jwtService.signAsync({
      sub: '550e8400-e29b-41d4-a716-446655440010',
      email: 'admin@example.com',
      role: 'admin',
    }, { expiresIn: 900 });

    // Geçersiz internal service key reddedilmeli.
    await request(app.getHttpServer())
      .post('/incidents/alerts')
      .set('X-Service-Key', 'wrong-key')
      .send({})
      .expect(401);

    // 1. Firing monitoring alert -> OPEN incident + EMAIL/TELEGRAM OPENED deliveries.
    const alertBase = {
      alertName: 'PaymentServiceDown',
      fingerprint: 'fp-payment-down',
      sourceService: 'payment-service',
      severity: IncidentSeverity.HIGH,
      title: 'Payment Service Down',
      description: 'Healthcheck failed',
      startsAt: '2026-12-10T10:00:00Z',
    };

    const firingRes = await request(app.getHttpServer())
      .post('/incidents/alerts')
      .set('X-Service-Key', internalKey)
      .send({ ...alertBase, status: MonitoringAlertStatus.FIRING })
      .expect(200);

    expect(firingRes.body.status).toBe(IncidentStatus.OPEN);
    expect(deliveriesStore.size).toBe(2); // EMAIL + TELEGRAM

    // 2. Claim -> Renew -> Sent / Failed akışı.
    const claimRes = await request(app.getHttpServer())
      .post('/notifications/internal/claim')
      .set('X-Service-Key', internalKey)
      .expect(200);

    expect(claimRes.body).toHaveLength(2);
    const emailItem = claimRes.body.find(
      (d: { channel: string }) => d.channel === NotificationChannel.EMAIL,
    );
    const telegramItem = claimRes.body.find(
      (d: { channel: string }) => d.channel === NotificationChannel.TELEGRAM,
    );

    // Yanlış lockId ile renew 409 dönmeli.
    await request(app.getHttpServer())
      .post(`/notifications/internal/${emailItem.id}/renew`)
      .set('X-Service-Key', internalKey)
      .send({ lockId: randomUUID() })
      .expect(409);

    // Doğru lockId ile renew ve sent başarılı olmalı.
    await request(app.getHttpServer())
      .post(`/notifications/internal/${emailItem.id}/renew`)
      .set('X-Service-Key', internalKey)
      .send({ lockId: emailItem.lockId })
      .expect(200);

    await request(app.getHttpServer())
      .patch(`/notifications/internal/${emailItem.id}/sent`)
      .set('X-Service-Key', internalKey)
      .send({ lockId: emailItem.lockId })
      .expect(200);

    // Telegram gönderimi failed olduğunda retry planlanmalı.
    await request(app.getHttpServer())
      .patch(`/notifications/internal/${telegramItem.id}/failed`)
      .set('X-Service-Key', internalKey)
      .send({ lockId: telegramItem.lockId, errorMessage: 'Telegram timeout' })
      .expect(200);

    expect(deliveriesStore.get(telegramItem.id)?.status).toBe(
      NotificationStatus.FAILED,
    );

    // 3. Resolved monitoring alert -> Incident RESOLVED + RESOLVED deliveries.
    const resolvedRes = await request(app.getHttpServer())
      .post('/incidents/alerts')
      .set('X-Service-Key', internalKey)
      .send({
        ...alertBase,
        status: MonitoringAlertStatus.RESOLVED,
        endsAt: '2026-12-10T10:15:00Z',
      })
      .expect(200);

    expect(resolvedRes.body.status).toBe(IncidentStatus.RESOLVED);
    expect(deliveriesStore.size).toBe(4); // 2 OPENED + 2 RESOLVED

    // EMAIL için OPENED sent olduğu için RESOLVED EMAIL claim edilebilir,
    // TELEGRAM için OPENED hala FAILED (attempts=1 < 5) olduğu için RESOLVED TELEGRAM bloklanmalı!
    const claimResolvedRes = await request(app.getHttpServer())
      .post('/notifications/internal/claim')
      .set('X-Service-Key', internalKey)
      .expect(200);

    expect(claimResolvedRes.body).toHaveLength(1);
    expect(claimResolvedRes.body[0].channel).toBe(NotificationChannel.EMAIL);
    expect(claimResolvedRes.body[0].eventType).toBe(
      NotificationEventType.RESOLVED,
    );

    // 4. Resolved incident yeniden açılamamalı (409).
    await request(app.getHttpServer())
      .patch(`/incidents/${firingRes.body.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: IncidentStatus.OPEN })
      .expect(409);

    // 5. Internal application incident idempotency.
    const eventId = randomUUID();
    const internalPayload = {
      eventId,
      title: 'Outbox Payment Failure',
      description: 'Payment failed',
      sourceService: 'payment-service',
      severity: IncidentSeverity.HIGH,
    };

    const appInc1 = await request(app.getHttpServer())
      .post('/incidents/internal')
      .set('X-Service-Key', internalKey)
      .send(internalPayload)
      .expect(201);

    const appInc2 = await request(app.getHttpServer())
      .post('/incidents/internal')
      .set('X-Service-Key', internalKey)
      .send(internalPayload)
      .expect(201);

    expect(appInc2.body.id).toBe(appInc1.body.id);

    // Health ve Metrics kontrolleri.
    await request(app.getHttpServer()).get('/health/live').expect(200);
    await request(app.getHttpServer()).get('/health/ready').expect(200);
    const metricsRes = await request(app.getHttpServer())
      .get('/metrics')
      .expect(200);
    expect(metricsRes.text).toContain('http_requests_total');
  });

  it.each([
    UserRole.ADMIN,
    UserRole.MANAGER,
  ])('%s incident oluşturabilmeli ve güncelleyebilmeli', async (role) => {
    const token = await jwtService.signAsync({
      sub: randomUUID(),
      email: `${role}@example.com`,
      role,
    }, { expiresIn: 900 });

    const payload = {
      title: 'RBAC Test Incident',
      description: 'Role authorization test',
      sourceService: 'payment-service',
      severity: IncidentSeverity.HIGH,
    };

    // Incident oluşturma
    const createRes = await request(app.getHttpServer())
      .post('/incidents')
      .set('Authorization', `Bearer ${token}`)
      .send(payload)
      .expect(201);

    const incidentId = createRes.body.id as string;

    expect(createRes.body.status).toBe(IncidentStatus.OPEN);
    expect(createRes.body.source).toBe(IncidentSource.MANUAL);

    // Incident listeleme
    const listRes = await request(app.getHttpServer())
      .get('/incidents')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(listRes.body).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: incidentId }),
      ]),
    );

    // Incident detay görüntüleme
    await request(app.getHttpServer())
      .get(`/incidents/${incidentId}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    // Incident durum güncelleme
    const updateRes = await request(app.getHttpServer())
      .patch(`/incidents/${incidentId}/status`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        status: IncidentStatus.INVESTIGATING,
      })
      .expect(200);

    expect(updateRes.body.status)
      .toBe(IncidentStatus.INVESTIGATING);

    expect(incidentsStore.get(incidentId)?.status)
      .toBe(IncidentStatus.INVESTIGATING);
  });

  it('developer yalnızca incident okuyabilmeli ve yetkisiz işlemler veri değiştirmemeli', async () => {
    const adminToken = await jwtService.signAsync({
      sub: randomUUID(),
      email: 'admin@example.com',
      role: UserRole.ADMIN,
    }, { expiresIn: 900 });

    const developerToken = await jwtService.signAsync({
      sub: randomUUID(),
      email: 'developer@example.com',
      role: UserRole.DEVELOPER,
    }, { expiresIn: 900 });

    const payload = {
      title: 'Developer RBAC Test',
      description: 'Unauthorized access test',
      sourceService: 'order-service',
      severity: IncidentSeverity.HIGH,
    };

    // Admin test için incident oluşturur.
    const createRes = await request(app.getHttpServer())
      .post('/incidents')
      .set('Authorization', `Bearer ${adminToken}`)
      .send(payload)
      .expect(201);

    const incidentId = createRes.body.id as string;

    // Developer listeleme yapabilmeli.
    const listRes = await request(app.getHttpServer())
      .get('/incidents')
      .set('Authorization', `Bearer ${developerToken}`)
      .expect(200);

    expect(listRes.body).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: incidentId }),
      ]),
    );

    // Developer detay görüntüleyebilmeli.
    const detailRes = await request(app.getHttpServer())
      .get(`/incidents/${incidentId}`)
      .set('Authorization', `Bearer ${developerToken}`)
      .expect(200);

    expect(detailRes.body.id).toBe(incidentId);

    // Yetkisiz işlemlerden önce mevcut verileri sakla.
    const incidentsBefore = Array.from(
      incidentsStore.values(),
    ).map((incident) => ({ ...incident }));

    const deliveriesBefore = Array.from(
      deliveriesStore.values(),
    ).map((delivery) => ({ ...delivery }));

    jest.clearAllMocks();

    // Developer incident oluşturamamalı.
    await request(app.getHttpServer())
      .post('/incidents')
      .set('Authorization', `Bearer ${developerToken}`)
      .send(payload)
      .expect(403);

    // Developer incident durumunu değiştirememeli.
    await request(app.getHttpServer())
      .patch(`/incidents/${incidentId}/status`)
      .set('Authorization', `Bearer ${developerToken}`)
      .send({
        status: IncidentStatus.RESOLVED,
      })
      .expect(403);

    // Incident ve bildirim kayıtları değişmemeli.
    expect(Array.from(incidentsStore.values()))
      .toEqual(incidentsBefore);

    expect(Array.from(deliveriesStore.values()))
      .toEqual(deliveriesBefore);

    expect(incidentsStore.get(incidentId)?.status)
      .toBe(IncidentStatus.OPEN);

    expect(mockIncidentRepository.save)
      .not.toHaveBeenCalled();

    expect(mockIncidentRepository.createQueryBuilder)
      .not.toHaveBeenCalled();

    expect(mockDeliveryRepository.createQueryBuilder)
      .not.toHaveBeenCalled();

    expect(mockDataSource.transaction)
      .not.toHaveBeenCalled();
  });

  it('tokensız kullanıcı incident endpointlerine erişememeli', async () => {
    const incidentId = randomUUID();

    await request(app.getHttpServer())
      .get('/incidents')
      .expect(401);

    await request(app.getHttpServer())
      .get(`/incidents/${incidentId}`)
      .expect(401);

    await request(app.getHttpServer())
      .post('/incidents')
      .send({
        title: 'Unauthorized Incident',
        description: 'Missing JWT',
        sourceService: 'payment-service',
        severity: IncidentSeverity.HIGH,
      })
      .expect(401);

    await request(app.getHttpServer())
      .patch(`/incidents/${incidentId}/status`)
      .send({
        status: IncidentStatus.RESOLVED,
      })
      .expect(401);

    expect(incidentsStore.size).toBe(0);
    expect(deliveriesStore.size).toBe(0);

    expect(mockDataSource.transaction)
      .not.toHaveBeenCalled();
  });
});
