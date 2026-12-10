
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource, getMetadataArgsStorage } from 'typeorm';
import { Logger } from '@nestjs/common';
import { OutboxWorker } from './outbox.worker';
import {
    OutboxEvent,
    OutboxStatus,
} from './entities/outbox-event.entity';
import {
    IncidentClientService,
} from '../incident-client/incident-client.service';
import { MetricsService } from '../metrics/metrics.service';

describe('OutboxWorker', () => {
    let worker: OutboxWorker;
    let logSpy: jest.SpyInstance;
    let warnSpy: jest.SpyInstance;
    let errorSpy: jest.SpyInstance;

    const payload = {
        title: 'Ödeme işlemi başarısız',
        description: 'Ödeme başarısız oldu',
        sourceService: 'payment-service',
        severity: 'high' as const,
        errorCode: 'PAYMENT_FAILED',
    };

    const makeEvent = (
        overrides: Partial<OutboxEvent> = {},
    ): OutboxEvent =>
        ({
            id: '550e8400-e29b-41d4-a716-446655440000',
            eventType: 'payment.failed',
            aggregateId: '550e8400-e29b-41d4-a716-446655440001',
            payload,
            status: OutboxStatus.PENDING,
            attempts: 0,
            nextAttemptAt: new Date(),
            createdAt: new Date(),
            sentAt: null,
            lockedAt: null,
            lockedBy: null,
            ...overrides,
        }) as OutboxEvent;

    const recoveryQueryBuilder = {
        update: jest.fn().mockReturnThis(),
        set: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        execute: jest.fn(),
    };

    const claimQueryBuilder = {
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        take: jest.fn().mockReturnThis(),
        setLock: jest.fn().mockReturnThis(),
        setOnLocked: jest.fn().mockReturnThis(),
        getMany: jest.fn(),
    };

    const repository = {
        createQueryBuilder: jest.fn(),
        update: jest.fn(),
        count: jest.fn().mockResolvedValue(0),
    };

    const managerRepository = {
        createQueryBuilder: jest.fn(),
    };

    const manager = {
        getRepository: jest.fn(),
        save: jest.fn(),
    };

    const dataSource = {
        transaction: jest.fn(),
    };

    const incidentClient = {
        createIncident: jest.fn(),
    };

    const metricsService = {
        incrementOutboxEventsSent: jest.fn(),
        incrementOutboxEventsRetried: jest.fn(),
        incrementOutboxEventsRecovered: jest.fn(),
        setOutboxEventsPending: jest.fn(),
    };

    beforeEach(async () => {
        jest.resetAllMocks();
        repository.count.mockResolvedValue(0);

        logSpy = jest
            .spyOn(Logger.prototype, 'log')
            .mockImplementation(() => { });

        warnSpy = jest
            .spyOn(Logger.prototype, 'warn')
            .mockImplementation(() => { });

        errorSpy = jest
            .spyOn(Logger.prototype, 'error')
            .mockImplementation(() => { });

        recoveryQueryBuilder.update.mockReturnThis();
        recoveryQueryBuilder.set.mockReturnThis();
        recoveryQueryBuilder.where.mockReturnThis();
        recoveryQueryBuilder.andWhere.mockReturnThis();

        claimQueryBuilder.where.mockReturnThis();
        claimQueryBuilder.andWhere.mockReturnThis();
        claimQueryBuilder.orderBy.mockReturnThis();
        claimQueryBuilder.take.mockReturnThis();
        claimQueryBuilder.setLock.mockReturnThis();
        claimQueryBuilder.setOnLocked.mockReturnThis();

        repository.createQueryBuilder.mockReturnValue(
            recoveryQueryBuilder,
        );

        recoveryQueryBuilder.execute.mockResolvedValue({
            affected: 0,
        });

        manager.getRepository.mockReturnValue(managerRepository);
        managerRepository.createQueryBuilder.mockReturnValue(
            claimQueryBuilder,
        );

        claimQueryBuilder.getMany.mockResolvedValue([]);
        manager.save.mockResolvedValue([]);
        repository.update.mockResolvedValue({ affected: 1 });
        incidentClient.createIncident.mockResolvedValue(undefined);

        dataSource.transaction.mockImplementation(
            async (callback: (entityManager: typeof manager) => Promise<unknown>) =>
                callback(manager),
        );

        const module: TestingModule = await Test.createTestingModule({
            providers: [
                OutboxWorker,
                {
                    provide: getRepositoryToken(OutboxEvent),
                    useValue: repository,
                },
                {
                    provide: IncidentClientService,
                    useValue: incidentClient,
                },
                {
                    provide: DataSource,
                    useValue: dataSource,
                },
                {
                    provide: MetricsService,
                    useValue: metricsService,
                },
            ],
        }).compile();

        worker = module.get<OutboxWorker>(OutboxWorker);
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it('PENDING olay başarıyla gönderildiğinde SENT olmalı', async () => {
        const event = makeEvent();
        claimQueryBuilder.getMany.mockResolvedValue([event]);

        await worker.processPendingEvents();

        expect(incidentClient.createIncident).toHaveBeenCalledWith({
            ...payload,
            eventId: event.id,
        });

        expect(repository.update).toHaveBeenCalledWith(
            {
                id: event.id,
                status: OutboxStatus.PROCESSING,
                lockedBy: expect.any(String),
            },
            expect.objectContaining({
                status: OutboxStatus.SENT,
                sentAt: expect.any(Date),
                lockedAt: null,
                lockedBy: null,
            }),
        );

        expect(event.status).toBe(OutboxStatus.PROCESSING);
        expect(event.lockedAt).toBeInstanceOf(Date);
        expect(event.lockedBy).toEqual(expect.any(String));
        expect(logSpy).toHaveBeenCalledWith(
            expect.objectContaining({
                sourceService: 'payment-service',
                component: 'outbox-worker',
                workerId: event.lockedBy,
                eventId: event.id,
                eventType: event.eventType,
                aggregateId: event.aggregateId,
                event: 'event_claimed',
                attempts: 0,
            }),
        );

        expect(logSpy).toHaveBeenCalledWith(
            expect.objectContaining({
                workerId: event.lockedBy,
                eventId: event.id,
                event: 'event_sent',
                status: OutboxStatus.SENT,
                attempts: 0,
            }),
        );
        // Başarılı gönderim sayacı bir kez artırılmalı.
        expect(
            metricsService.incrementOutboxEventsSent,
        ).toHaveBeenCalledTimes(1);

        // Başarılı gönderimde retry sayacı artmamalı.
        expect(
            metricsService.incrementOutboxEventsRetried,
        ).not.toHaveBeenCalled();
    });

    it('HTTP isteği başarısızsa retry için PENDING yapmalı', async () => {
        const event = makeEvent({ attempts: 0 });

        claimQueryBuilder.getMany.mockResolvedValue([event]);
        incidentClient.createIncident.mockRejectedValue(
            new Error('Incident Service erişilemiyor'),
        );

        const before = Date.now();

        await worker.processPendingEvents();

        const after = Date.now();

        expect(repository.update).toHaveBeenCalledWith(
            {
                id: event.id,
                status: OutboxStatus.PROCESSING,
                lockedBy: expect.any(String),
            },
            expect.objectContaining({
                status: OutboxStatus.PENDING,
                attempts: 1,
                nextAttemptAt: expect.any(Date),
                lockedAt: null,
                lockedBy: null,
            }),
        );

        const update = repository.update.mock.calls[1][1] as {
            nextAttemptAt: Date;
        };

        expect(update.nextAttemptAt.getTime()).toBeGreaterThanOrEqual(
            before + 10_000,
        );
        expect(update.nextAttemptAt.getTime()).toBeLessThanOrEqual(
            after + 10_000,
        );
        expect(warnSpy).toHaveBeenCalledWith(
            expect.objectContaining({
                sourceService: 'payment-service',
                component: 'outbox-worker',
                workerId: event.lockedBy,
                eventId: event.id,
                event: 'retry_scheduled',
                status: OutboxStatus.PENDING,
                attempts: 1,
                delaySeconds: 10,
                nextAttemptAt: update.nextAttemptAt.toISOString(),
            }),
        );

        expect(logSpy).not.toHaveBeenCalledWith(
            expect.objectContaining({
                eventId: event.id,
                event: 'event_sent',
            }),
        );
        // Retry planlandığı için sayaç artırılmalı.
        expect(
            metricsService.incrementOutboxEventsRetried,
        ).toHaveBeenCalledTimes(1);

        // Event gönderilemediği için SENT sayacı artmamalı.
        expect(
            metricsService.incrementOutboxEventsSent,
        ).not.toHaveBeenCalled();
    });

    it('takılı kalan PROCESSING kayıtlarını kurtarmalı', async () => {
        recoveryQueryBuilder.execute.mockResolvedValue({
            affected: 2,
        });

        await worker.processPendingEvents();

        expect(recoveryQueryBuilder.set).toHaveBeenCalledWith(
            expect.objectContaining({
                status: OutboxStatus.PENDING,
                nextAttemptAt: expect.any(Date),
                lockedAt: null,
                lockedBy: null,
            }),
        );

        expect(recoveryQueryBuilder.andWhere).toHaveBeenCalledWith(
            'locked_at <= :timeout',
            expect.objectContaining({
                timeout: expect.any(Date),
            }),
        );

        expect(dataSource.transaction).toHaveBeenCalledTimes(1);
        expect(warnSpy).toHaveBeenCalledWith(
            expect.objectContaining({
                sourceService: 'payment-service',
                component: 'outbox-worker',
                workerId: expect.any(String),
                event: 'events_recovered',
                recoveredCount: 2,
                leaseTimeoutMs: 60_000,
            }),
        );
        // Kurtarılan iki kayıt metriğe yansıtılmalı.
        expect(
            metricsService.incrementOutboxEventsRecovered,
        ).toHaveBeenCalledWith(2);

        expect(
            metricsService.incrementOutboxEventsRecovered,
        ).toHaveBeenCalledTimes(1);
    });


    it('aynı worker eşzamanlı ikinci kez çalışmamalı', async () => {
        let releaseTransaction!: (events: OutboxEvent[]) => void;

        dataSource.transaction.mockImplementation(
            () =>
                new Promise<OutboxEvent[]>((resolve) => {
                    releaseTransaction = resolve;
                }),
        );

        const firstRun = worker.processPendingEvents();

        // İlk çalışmanın transaction aşamasına ulaşmasını bekle.
        await new Promise<void>((resolve) => setImmediate(resolve));

        // Worker hâlâ çalışırken ikinci kez çağır.
        await worker.processPendingEvents();

        // İkinci çağrı yeni transaction başlatmamalı.
        expect(dataSource.transaction).toHaveBeenCalledTimes(1);

        // Transaction'ı boş olay listesiyle tamamla.
        releaseTransaction([]);

        // İlk worker işleminin tamamlanmasını bekle.
        await firstRun;
    });


    it('kayıt seçerken SKIP LOCKED kullanmalı', async () => {
        await worker.processPendingEvents();

        expect(claimQueryBuilder.setLock).toHaveBeenCalledWith(
            'pessimistic_write',
        );

        expect(claimQueryBuilder.setOnLocked).toHaveBeenCalledWith(
            'skip_locked',
        );

        expect(claimQueryBuilder.take).toHaveBeenCalledWith(5);
    });

    it('seçilen kayıtları PROCESSING durumuna almalı', async () => {
        const event = makeEvent();
        claimQueryBuilder.getMany.mockResolvedValue([event]);

        await worker.processPendingEvents();

        expect(manager.save).toHaveBeenCalledWith(
            OutboxEvent,
            [
                expect.objectContaining({
                    id: event.id,
                    status: OutboxStatus.PROCESSING,
                    lockedAt: expect.any(Date),
                    lockedBy: expect.any(String),
                }),
            ],
        );
    });
    it('worker yalnızca kendi sahiplendiği kaydı güncellemeli', async () => {
        const event = makeEvent();

        claimQueryBuilder.getMany.mockResolvedValue([event]);

        await worker.processPendingEvents();

        expect(event.lockedBy).toEqual(expect.any(String));

        expect(repository.update).toHaveBeenCalledWith(
            expect.objectContaining({
                id: event.id,
                status: OutboxStatus.PROCESSING,
                lockedBy: event.lockedBy,
            }),
            expect.objectContaining({
                status: OutboxStatus.SENT,
                lockedAt: null,
                lockedBy: null,
            }),
        );
    });

    it('lease sahipliği kaybedilirse incident göndermemeli', async () => {
        const event = makeEvent();

        claimQueryBuilder.getMany.mockResolvedValue([event]);

        // Lease yenilemesi başarısız: kayıt artık bu worker'a ait değil.
        repository.update.mockResolvedValueOnce({
            affected: 0,
        });

        await worker.processPendingEvents();

        expect(incidentClient.createIncident).not.toHaveBeenCalled();

        expect(repository.update).toHaveBeenCalledTimes(1);

        expect(repository.update).toHaveBeenCalledWith(
            {
                id: event.id,
                status: OutboxStatus.PROCESSING,
                lockedBy: event.lockedBy,
            },
            {
                lockedAt: expect.any(Date),
            },
        );
        expect(warnSpy).toHaveBeenCalledWith(
            expect.objectContaining({
                workerId: event.lockedBy,
                eventId: event.id,
                event: 'lease_lost',
                stage: 'before_send',
            }),
        );

        expect(logSpy).not.toHaveBeenCalledWith(
            expect.objectContaining({
                eventId: event.id,
                event: 'event_sent',
            }),
        );
        // Sahiplik kaybedildiğinde işlem sayaçları artmamalı.
        expect(
            metricsService.incrementOutboxEventsSent,
        ).not.toHaveBeenCalled();

        expect(
            metricsService.incrementOutboxEventsRetried,
        ).not.toHaveBeenCalled();
    });


    it('gönderim sonrası sahiplik kaybedilirse başarı logu yerine uyarı vermeli', async () => {
        const event = makeEvent();

        claimQueryBuilder.getMany.mockResolvedValue([event]);

        repository.update.mockResolvedValueOnce({
            affected: 1,
        });

        repository.update.mockResolvedValueOnce({
            affected: 0,
        });

        await worker.processPendingEvents();

        expect(incidentClient.createIncident).toHaveBeenCalledTimes(1);

        expect(repository.update).toHaveBeenCalledTimes(2);

        expect(logSpy).not.toHaveBeenCalledWith(
            expect.objectContaining({
                event: 'event_sent',
                eventId: event.id,
            }),
        );

        expect(warnSpy).toHaveBeenCalledWith(
            expect.objectContaining({
                sourceService: 'payment-service',
                component: 'outbox-worker',
                workerId: event.lockedBy,
                event: 'lease_lost',
                eventId: event.id,
                stage: 'after_send',
            }),
        );
        // Sahiplik kaybedildiğinde işlem sayaçları artmamalı.
        expect(
            metricsService.incrementOutboxEventsSent,
        ).not.toHaveBeenCalled();

        expect(
            metricsService.incrementOutboxEventsRetried,
        ).not.toHaveBeenCalled();
    });


    it('retry sırasında sahiplik kaybedilirse uyarı vermeli', async () => {
        const event = makeEvent();

        claimQueryBuilder.getMany.mockResolvedValue([event]);

        // Lease yenilemesi başarılı.
        repository.update.mockResolvedValueOnce({
            affected: 1,
        });

        // Retry güncellemesi başarısız.
        repository.update.mockResolvedValueOnce({
            affected: 0,
        });

        incidentClient.createIncident.mockRejectedValue(
            new Error('Incident Service erişilemiyor'),
        );

        await worker.processPendingEvents();

        expect(incidentClient.createIncident).toHaveBeenCalledTimes(1);

        expect(repository.update).toHaveBeenCalledTimes(2);

        expect(warnSpy).toHaveBeenCalledWith(
            expect.objectContaining({
                workerId: event.lockedBy,
                eventId: event.id,
                event: 'lease_lost',
                stage: 'retry_update',
            }),
        );

        expect(warnSpy).not.toHaveBeenCalledWith(
            expect.objectContaining({
                eventId: event.id,
                event: 'retry_scheduled',
            }),
        );

        expect(logSpy).not.toHaveBeenCalledWith(
            expect.objectContaining({
                eventId: event.id,
                event: 'event_sent',
            }),
        );
        // Sahiplik kaybedildiğinde işlem sayaçları artmamalı.
        expect(
            metricsService.incrementOutboxEventsSent,
        ).not.toHaveBeenCalled();

        expect(
            metricsService.incrementOutboxEventsRetried,
        ).not.toHaveBeenCalled();
    });

    it('beklenmeyen Worker hatasını loglamalı ve yeniden çalışabilmeli', async () => {
        recoveryQueryBuilder.execute.mockRejectedValueOnce(
            new Error('Database connection failed'),
        );

        await worker.processPendingEvents();

        expect(errorSpy).toHaveBeenCalledWith(
            expect.objectContaining({
                sourceService: 'payment-service',
                component: 'outbox-worker',
                workerId: expect.any(String),
                event: 'worker_failed',
                errorType: 'Error',
            }),
        );

        expect(dataSource.transaction).not.toHaveBeenCalled();

        // Veritabanı tekrar erişilebilir durumda.
        recoveryQueryBuilder.execute.mockResolvedValue({
            affected: 0,
        });

        await worker.processPendingEvents();

        expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    });

    it('bekleyen event sayısını metriğe yansıtmalı', async () => {
        // Veritabanında 5 bekleyen event olduğunu simüle et.
        repository.count.mockResolvedValue(5);

        await worker.processPendingEvents();

        // Yalnızca PENDING kayıtlar sayılmalı.
        expect(repository.count).toHaveBeenCalledWith({
            where: {
                status: OutboxStatus.PENDING,
            },
        });

        expect(
            metricsService.setOutboxEventsPending,
        ).toHaveBeenCalledWith(5);

        expect(
            metricsService.setOutboxEventsPending,
        ).toHaveBeenCalledTimes(1);
    });

    it('bekleyen event kalmadığında gauge sıfırlanmalı', async () => {
        repository.count.mockResolvedValueOnce(5);

        await worker.processPendingEvents();

        // İkinci çalışmada bekleyen event kalmadığını simüle et.
        repository.count.mockResolvedValueOnce(0);

        await worker.processPendingEvents();

        expect(
            metricsService.setOutboxEventsPending,
        ).toHaveBeenNthCalledWith(1, 5);

        expect(
            metricsService.setOutboxEventsPending,
        ).toHaveBeenNthCalledWith(2, 0);
    });

    it('bekleyen event sayısı ölçülemezse gauge güncellenmemeli', async () => {
        // Veritabanı sorgusunun başarısız olmasını simüle et.
        repository.count.mockRejectedValueOnce(
            new Error('Database connection failed'),
        );

        await worker.processPendingEvents();

        // Hatalı ölçüm metriğe yansıtılmamalı.
        expect(
            metricsService.setOutboxEventsPending,
        ).not.toHaveBeenCalled();

        // Ölçüm hatasından sonra worker tekrar çalışabilmeli.
        repository.count.mockResolvedValueOnce(3);

        await worker.processPendingEvents();

        expect(
            metricsService.setOutboxEventsPending,
        ).toHaveBeenCalledWith(3);
    });

    it('bekleyen event sayımı non-Error fırlatırsa UnknownError loglamalı ve worker kilitli kalmamalı', async () => {
        repository.count.mockRejectedValueOnce('string-count-error');

        await worker.processPendingEvents();

        expect(warnSpy).toHaveBeenCalledWith(
            expect.objectContaining({
                event: 'pending_metrics_update_failed',
                errorType: 'UnknownError',
            }),
        );

        repository.count.mockResolvedValueOnce(1);
        await worker.processPendingEvents();
        expect(metricsService.setOutboxEventsPending).toHaveBeenCalledWith(1);
    });

    it('worker gövdesi non-Error fırlatırsa UnknownError loglamalı', async () => {
        recoveryQueryBuilder.execute.mockRejectedValueOnce('non-error-failure');

        await worker.processPendingEvents();

        expect(errorSpy).toHaveBeenCalledWith(
            expect.objectContaining({
                event: 'worker_failed',
                errorType: 'UnknownError',
            }),
        );
    });

    it('OutboxEvent tarih kolonları timestamptz ve mevcut özelliklerle tanımlanmalı', () => {
        const columns = getMetadataArgsStorage().columns.filter(
            (col) => col.target === OutboxEvent,
        );

        const byProperty = new Map(
            columns.map((col) => [col.propertyName, col]),
        );

        expect(byProperty.get('nextAttemptAt')?.options).toEqual(
            expect.objectContaining({
                name: 'next_attempt_at',
                type: 'timestamptz',
            }),
        );
        expect(
            typeof byProperty.get('nextAttemptAt')?.options.default,
        ).toBe('function');

        expect(byProperty.get('createdAt')?.options).toEqual(
            expect.objectContaining({
                name: 'created_at',
                type: 'timestamptz',
            }),
        );

        expect(byProperty.get('sentAt')?.options).toEqual(
            expect.objectContaining({
                name: 'sent_at',
                type: 'timestamptz',
                nullable: true,
            }),
        );

        expect(byProperty.get('lockedAt')?.options).toEqual(
            expect.objectContaining({
                name: 'locked_at',
                type: 'timestamptz',
                nullable: true,
            }),
        );
    });

    it('event seçimi, lease yenileme ve sentAt zamanlarını mutlak Date olarak yazmalı', async () => {
        const event = makeEvent();
        claimQueryBuilder.getMany.mockResolvedValue([event]);

        const before = Date.now();
        await worker.processPendingEvents();
        const after = Date.now();

        const claimNowArg = claimQueryBuilder.andWhere.mock.calls.find(
            ([query]) => query === 'event.nextAttemptAt <= :now',
        )?.[1] as { now: Date } | undefined;

        expect(claimNowArg?.now).toBeInstanceOf(Date);
        expect(claimNowArg!.now.getTime()).toBeGreaterThanOrEqual(before);
        expect(claimNowArg!.now.getTime()).toBeLessThanOrEqual(after);

        expect(event.lockedAt).toBeInstanceOf(Date);
        expect(event.lockedAt!.getTime()).toBeGreaterThanOrEqual(before);
        expect(event.lockedAt!.getTime()).toBeLessThanOrEqual(after);

        const renewPayload = repository.update.mock.calls[0][1] as {
            lockedAt: Date;
        };
        expect(renewPayload.lockedAt).toBeInstanceOf(Date);
        expect(renewPayload.lockedAt.getTime()).toBeGreaterThanOrEqual(before);
        expect(renewPayload.lockedAt.getTime()).toBeLessThanOrEqual(after);

        const sentPayload = repository.update.mock.calls[1][1] as {
            sentAt: Date;
        };
        expect(sentPayload.sentAt).toBeInstanceOf(Date);
        expect(sentPayload.sentAt.getTime()).toBeGreaterThanOrEqual(before);
        expect(sentPayload.sentAt.getTime()).toBeLessThanOrEqual(after);
    });

    it('recovery sorgusu tam olarak 60 saniyelik lease timeout penceresi kullanmalı', async () => {
        recoveryQueryBuilder.execute.mockResolvedValue({ affected: 1 });

        const before = Date.now();
        await worker.processPendingEvents();
        const after = Date.now();

        const setPayload = recoveryQueryBuilder.set.mock.calls[0][0] as {
            nextAttemptAt: Date;
            lockedAt: Date | null;
            lockedBy: string | null;
            status: OutboxStatus;
        };
        expect(setPayload.status).toBe(OutboxStatus.PENDING);
        expect(setPayload.lockedAt).toBeNull();
        expect(setPayload.lockedBy).toBeNull();
        expect(setPayload.nextAttemptAt).toBeInstanceOf(Date);
        expect(setPayload.nextAttemptAt.getTime()).toBeGreaterThanOrEqual(
            before,
        );
        expect(setPayload.nextAttemptAt.getTime()).toBeLessThanOrEqual(after);

        const timeoutArg = recoveryQueryBuilder.andWhere.mock.calls.find(
            ([query]) => query === 'locked_at <= :timeout',
        )?.[1] as { timeout: Date } | undefined;

        expect(timeoutArg?.timeout).toBeInstanceOf(Date);
        expect(timeoutArg!.timeout.getTime()).toBeGreaterThanOrEqual(
            before - 60_000,
        );
        expect(timeoutArg!.timeout.getTime()).toBeLessThanOrEqual(
            after - 60_000,
        );
    });

    it.each([
        { initialAttempts: 0, expectedAttempts: 1, expectedDelaySeconds: 10 },
        { initialAttempts: 1, expectedAttempts: 2, expectedDelaySeconds: 20 },
        { initialAttempts: 2, expectedAttempts: 3, expectedDelaySeconds: 40 },
        { initialAttempts: 4, expectedAttempts: 5, expectedDelaySeconds: 160 },
        { initialAttempts: 5, expectedAttempts: 6, expectedDelaySeconds: 300 },
        { initialAttempts: 10, expectedAttempts: 11, expectedDelaySeconds: 300 },
    ])(
        'attempts=$initialAttempts iken exponential backoff ile $expectedDelaySeconds sn sonrasını planlamalı',
        async ({ initialAttempts, expectedAttempts, expectedDelaySeconds }) => {
            const event = makeEvent({ attempts: initialAttempts });
            claimQueryBuilder.getMany.mockResolvedValue([event]);
            incidentClient.createIncident.mockRejectedValue(
                new Error('Incident Service erişilemiyor'),
            );

            const before = Date.now();
            await worker.processPendingEvents();
            const after = Date.now();

            const retryPayload = repository.update.mock.calls[1][1] as {
                attempts: number;
                nextAttemptAt: Date;
            };

            expect(retryPayload.attempts).toBe(expectedAttempts);
            expect(retryPayload.nextAttemptAt).toBeInstanceOf(Date);
            expect(retryPayload.nextAttemptAt.getTime()).toBeGreaterThanOrEqual(
                before + expectedDelaySeconds * 1000,
            );
            expect(retryPayload.nextAttemptAt.getTime()).toBeLessThanOrEqual(
                after + expectedDelaySeconds * 1000,
            );
        },
    );

});
