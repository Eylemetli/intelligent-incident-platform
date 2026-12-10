import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource, LessThanOrEqual, In } from 'typeorm';

import { NotificationsService } from './notifications.service';
import { NotificationDelivery } from './entities/notification-delivery.entity';
import { NotificationChannel } from './enums/notification-channel.enum';
import { NotificationEventType } from './enums/notification-event-type.enum';
import { NotificationStatus } from './enums/notification-status.enum';

import {
  Incident,
  IncidentSeverity,
  IncidentStatus,
  IncidentSource,
} from '../incidents/entities/incident.entity';

describe('NotificationsService', () => {
  let service: NotificationsService;

  const queryBuilder = {
    insert: jest.fn(),
    into: jest.fn(),
    values: jest.fn(),
    orIgnore: jest.fn(),
    execute: jest.fn(),
    where: jest.fn(),
    andWhere: jest.fn(),
    orderBy: jest.fn(),
    addOrderBy: jest.fn(),
    take: jest.fn(),
    setLock: jest.fn(),
    setOnLocked: jest.fn(),
    getMany: jest.fn(),
    update: jest.fn(),
    set: jest.fn(),
  };

  const repository = {
    createQueryBuilder: jest.fn(),
    find: jest.fn(),
    findOne: jest.fn(),
    save: jest.fn(),
    update: jest.fn(),
  };

  const entityManager = {
    getRepository: jest.fn(),
  };

  const dataSource = {
    transaction: jest.fn(),
    getRepository: jest.fn(),
  };

  const incidentRepository = {
    find: jest.fn(),
  };

  // Testlerde kullanılacak örnek Incident.
  const makeIncident = (
    overrides: Partial<Incident> = {},
  ): Incident => ({
    id: 'incident-123',
    title: 'Payment Service Down',
    description: 'Payment Service is unreachable.',
    sourceService: 'payment-service',
    source: IncidentSource.MONITORING,
    severity: IncidentSeverity.CRITICAL,
    status: IncidentStatus.OPEN,
    createdAt: new Date(),
    updatedAt: new Date(),
    resolvedAt: null,
    eventId: null,
    errorCode: 'ServiceDown',
    alertName: 'ServiceDown',
    alertFingerprint: 'notification-unit-test',
    alertStartsAt: new Date(),
    ...overrides,
  });

  const makeDelivery = (
    overrides: Partial<NotificationDelivery> = {},
  ): NotificationDelivery => ({
    id: 'delivery-123',
    incidentId: 'incident-123',
    eventType: NotificationEventType.OPENED,
    channel: NotificationChannel.EMAIL,
    status: NotificationStatus.PENDING,
    attempts: 0,
    lastError: null,
    nextAttemptAt: new Date(),
    lockedAt: null,
    lockedBy: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    sentAt: null,
    incident: makeIncident(),
    ...overrides,
  });

  beforeEach(async () => {
    jest.resetAllMocks();
    dataSource.getRepository.mockReturnValue(incidentRepository);
    incidentRepository.find.mockResolvedValue([]);

    repository.createQueryBuilder
      .mockReturnValue(queryBuilder);

    // QueryBuilder zincirleme metotları.
    queryBuilder.insert.mockReturnThis();
    queryBuilder.into.mockReturnThis();
    queryBuilder.values.mockReturnThis();
    queryBuilder.orIgnore.mockReturnThis();
    queryBuilder.where.mockReturnThis();
    queryBuilder.andWhere.mockReturnThis();
    queryBuilder.orderBy.mockReturnThis();
    queryBuilder.addOrderBy.mockReturnThis();
    queryBuilder.take.mockReturnThis();
    queryBuilder.setLock.mockReturnThis();
    queryBuilder.setOnLocked.mockReturnThis();
    queryBuilder.update.mockReturnThis();
    queryBuilder.set.mockReturnThis();

    queryBuilder.execute.mockResolvedValue({
      affected: 1,
    });

    queryBuilder.getMany.mockResolvedValue([]);

    repository.find.mockResolvedValue([]);
    repository.update.mockResolvedValue({
      affected: 1,
    });

    entityManager.getRepository
      .mockReturnValue(repository);

    dataSource.transaction.mockImplementation(
      async (callback) => callback(entityManager),
    );

    const module: TestingModule =
      await Test.createTestingModule({
        providers: [
          NotificationsService,
          {
            provide: getRepositoryToken(
              NotificationDelivery,
            ),
            useValue: repository,
          },
          {
            provide: DataSource,
            useValue: dataSource,
          },
        ],
      }).compile();

    service = module.get<NotificationsService>(
      NotificationsService,
    );
  });

  it('service tanımlanmış olmalı', () => {
    expect(service).toBeDefined();
  });
  describe('createDeliveries', () => {

    it('low severity için bildirim oluşturmamalı', async () => {
      const incident = makeIncident({
        severity: IncidentSeverity.LOW,
      });

      const result = await service.createDeliveries(
        incident,
        NotificationEventType.OPENED,
      );

      expect(result).toEqual([]);

      expect(repository.createQueryBuilder)
        .not.toHaveBeenCalled();

      expect(repository.find)
        .not.toHaveBeenCalled();
    });

    it('medium severity için yalnızca email oluşturmalı', async () => {
      const incident = makeIncident({
        severity: IncidentSeverity.MEDIUM,
      });

      await service.createDeliveries(
        incident,
        NotificationEventType.OPENED,
      );

      expect(queryBuilder.values)
        .toHaveBeenCalledWith([
          {
            incidentId: incident.id,
            eventType: NotificationEventType.OPENED,
            channel: NotificationChannel.EMAIL,
            status: NotificationStatus.PENDING,
            attempts: 0,
          },
        ]);
    });

    it.each([
      IncidentSeverity.HIGH,
      IncidentSeverity.CRITICAL,
    ])('%s severity için email ve telegram oluşturmalı',
      async (severity) => {

        const incident = makeIncident({ severity });

        await service.createDeliveries(
          incident,
          NotificationEventType.OPENED,
        );

        expect(queryBuilder.values)
          .toHaveBeenCalledWith([
            {
              incidentId: incident.id,
              eventType: NotificationEventType.OPENED,
              channel: NotificationChannel.EMAIL,
              status: NotificationStatus.PENDING,
              attempts: 0,
            },
            {
              incidentId: incident.id,
              eventType: NotificationEventType.OPENED,
              channel: NotificationChannel.TELEGRAM,
              status: NotificationStatus.PENDING,
              attempts: 0,
            },
          ]);
      },
    );
  });

  it('tekrarlanan kayıtlar için orIgnore kullanmalı', async () => {
    const incident = makeIncident();

    await service.createDeliveries(
      incident,
      NotificationEventType.OPENED,
    );

    expect(queryBuilder.insert)
      .toHaveBeenCalledTimes(1);

    expect(queryBuilder.into)
      .toHaveBeenCalledWith(NotificationDelivery);

    expect(queryBuilder.orIgnore)
      .toHaveBeenCalledTimes(1);

    expect(queryBuilder.execute)
      .toHaveBeenCalledTimes(1);
  });

  it('oluşturulan bildirim kayıtlarını döndürmeli', async () => {
    const incident = makeIncident();

    const deliveries = [
      {
        id: 'delivery-1',
        incidentId: incident.id,
        channel: NotificationChannel.EMAIL,
      },
      {
        id: 'delivery-2',
        incidentId: incident.id,
        channel: NotificationChannel.TELEGRAM,
      },
    ];

    repository.find.mockResolvedValue(deliveries);

    const result = await service.createDeliveries(
      incident,
      NotificationEventType.OPENED,
    );

    expect(repository.find).toHaveBeenCalledWith({
      where: {
        incidentId: incident.id,
        eventType: NotificationEventType.OPENED,
      },
    });

    expect(result).toEqual(deliveries);
  });

  it('manager verilirse transaction repository kullanmalı', async () => {
    const incident = makeIncident();

    // Transaction repository'sini normal repository'den ayır.
    const transactionRepository = {
      createQueryBuilder: jest.fn()
        .mockReturnValue(queryBuilder),
      find: jest.fn().mockResolvedValue([]),
    };

    entityManager.getRepository
      .mockReturnValue(transactionRepository);

    await service.createDeliveries(
      incident,
      NotificationEventType.OPENED,
      entityManager as any,
    );

    expect(entityManager.getRepository)
      .toHaveBeenCalledWith(NotificationDelivery);

    expect(transactionRepository.createQueryBuilder)
      .toHaveBeenCalledTimes(1);

    expect(transactionRepository.find)
      .toHaveBeenCalledTimes(1);

    expect(repository.createQueryBuilder)
      .not.toHaveBeenCalled();

    expect(repository.find)
      .not.toHaveBeenCalled();
  });

  it('resolved olayı için çözüm bildirimleri oluşturmalı', async () => {
    const incident = makeIncident({
      status: IncidentStatus.RESOLVED,
      resolvedAt: new Date(),
    });

    await service.createDeliveries(
      incident,
      NotificationEventType.RESOLVED,
    );

    expect(queryBuilder.values).toHaveBeenCalledWith([
      expect.objectContaining({
        incidentId: incident.id,
        eventType: NotificationEventType.RESOLVED,
        channel: NotificationChannel.EMAIL,
      }),
      expect.objectContaining({
        incidentId: incident.id,
        eventType: NotificationEventType.RESOLVED,
        channel: NotificationChannel.TELEGRAM,
      }),
    ]);
  });

  it('veritabanı hatasını gizlememeli', async () => {
    const incident = makeIncident();

    const error = new Error('Notification insert failed');

    queryBuilder.execute.mockRejectedValueOnce(error);

    await expect(
      service.createDeliveries(
        incident,
        NotificationEventType.OPENED,
      ),
    ).rejects.toBe(error);

    expect(repository.find)
      .not.toHaveBeenCalled();
  });

  describe('claimDeliveries', () => {

    it('bekleyen bildirim yoksa boş dizi dönmeli', async () => {
      queryBuilder.getMany.mockResolvedValue([]);

      const result = await service.claimDeliveries();

      expect(result).toEqual([]);

      expect(dataSource.transaction)
        .toHaveBeenCalledTimes(1);

      expect(repository.save)
        .not.toHaveBeenCalled();
    });

    it('bildirimleri processing durumuna geçirmeli', async () => {
      const delivery = makeDelivery();

      queryBuilder.getMany.mockResolvedValue([delivery]);

      repository.save.mockImplementation(
        async (deliveries) => deliveries,
      );

      const result = await service.claimDeliveries();

      expect(result).toHaveLength(1);

      expect(result[0].status)
        .toBe(NotificationStatus.PROCESSING);

      expect(result[0].attempts).toBe(1);

      expect(result[0].lockedAt)
        .toBeInstanceOf(Date);

      expect(result[0].lockedBy)
        .toEqual(expect.any(String));

      expect(repository.save)
        .toHaveBeenCalledTimes(1);
    });

    it('pending ve failed durumundaki kayıtları sorgulamalı', async () => {
      await service.claimDeliveries();

      expect(queryBuilder.where).toHaveBeenCalledWith(
        'delivery.status IN (:...statuses)',
        {
          statuses: [
            NotificationStatus.PENDING,
            NotificationStatus.FAILED,
          ],
        },
      );
    });

    it('yalnızca gönderim zamanı gelmiş kayıtları sorgulamalı', async () => {
      await service.claimDeliveries();

      expect(queryBuilder.andWhere)
        .toHaveBeenCalledWith(
          'delivery.nextAttemptAt <= CURRENT_TIMESTAMP',
        );
    });

    it('maksimum deneme sınırını uygulamalı', async () => {
      await service.claimDeliveries();

      expect(queryBuilder.andWhere)
        .toHaveBeenCalledWith(
          'delivery.attempts < :maxAttempts',
          { maxAttempts: 5 },
        );
    });

    it('batch boyutu en fazla 5 olmalı', async () => {
      await service.claimDeliveries();

      expect(queryBuilder.take)
        .toHaveBeenCalledWith(5);
    });

    it('kayıtları gönderim zamanına göre sıralamalı', async () => {
      await service.claimDeliveries();

      expect(queryBuilder.orderBy)
        .toHaveBeenCalledWith(
          'delivery.nextAttemptAt',
          'ASC',
        );

      expect(queryBuilder.addOrderBy)
        .toHaveBeenCalledWith(
          'delivery.id',
          'ASC',
        );
    });

    it('eşzamanlı worker işlemleri için SKIP LOCKED kullanmalı', async () => {
      await service.claimDeliveries();

      expect(queryBuilder.setLock)
        .toHaveBeenCalledWith('pessimistic_write');

      expect(queryBuilder.setOnLocked)
        .toHaveBeenCalledWith('skip_locked');
    });

    it('failed kaydın deneme sayısını artırmalı', async () => {
      const delivery = makeDelivery({
        status: NotificationStatus.FAILED,
        attempts: 2,
      });

      queryBuilder.getMany.mockResolvedValue([delivery]);

      repository.save.mockImplementation(
        async (deliveries) => deliveries,
      );

      const result = await service.claimDeliveries();

      expect(result[0].attempts).toBe(3);

      expect(result[0].status)
        .toBe(NotificationStatus.PROCESSING);
    });

    it('aynı batch içindeki kayıtlara aynı lockId vermeli', async () => {
      const deliveries = [
        makeDelivery({ id: 'delivery-1' }),
        makeDelivery({ id: 'delivery-2' }),
      ];

      queryBuilder.getMany.mockResolvedValue(deliveries);

      repository.save.mockImplementation(
        async (records) => records,
      );

      const result = await service.claimDeliveries();

      expect(result[0].lockedBy).not.toBeNull();

      expect(result[0].lockedBy)
        .toBe(result[1].lockedBy);
    });

    it('claim öncesinde süresi dolmuş kilitleri kurtarmalı', async () => {
      const recoverSpy = jest.spyOn(
        service,
        'recoverExpiredLocks',
      );

      await service.claimDeliveries();

      expect(recoverSpy).toHaveBeenCalledTimes(1);

      // Recovery işlemi transaction öncesinde çalışmalı.
      expect(
        recoverSpy.mock.invocationCallOrder[0],
      ).toBeLessThan(
        dataSource.transaction.mock.invocationCallOrder[0],
      );

      recoverSpy.mockRestore();
    });

    it('transaction hatasını gizlememeli', async () => {
      const error = new Error('Claim transaction failed');

      dataSource.transaction.mockRejectedValueOnce(error);

      await expect(
        service.claimDeliveries(),
      ).rejects.toBe(error);
    });
  });

  describe('markAsSent', () => {

    it('başarılı bildirimi sent durumuna geçirmeli', async () => {
      repository.update.mockResolvedValue({
        affected: 1,
      });

      const result = await service.markAsSent(
        'delivery-123',
        'lock-123',
      );

      expect(result).toBe(true);

      expect(repository.update).toHaveBeenCalledWith(
        {
          id: 'delivery-123',
          status: NotificationStatus.PROCESSING,
          lockedBy: 'lock-123',
          lockedAt: expect.any(Object),
        },
        {
          status: NotificationStatus.SENT,
          sentAt: expect.any(Date),
          lockedAt: null,
          lockedBy: null,
          lastError: null,
        },
      );
    });

    it('kayıt güncellenemezse false dönmeli', async () => {
      repository.update.mockResolvedValue({
        affected: 0,
      });

      const result = await service.markAsSent(
        'delivery-123',
        'invalid-lock',
      );

      expect(result).toBe(false);
    });

    it('veritabanı hatasını gizlememeli', async () => {
      const error = new Error('Update failed');

      repository.update.mockRejectedValueOnce(error);

      await expect(
        service.markAsSent(
          'delivery-123',
          'lock-123',
        ),
      ).rejects.toBe(error);
    });
  });

  describe('markAsFailed', () => {

    it('başarısız bildirimi failed durumuna geçirmeli', async () => {
      const delivery = makeDelivery({
        status: NotificationStatus.PROCESSING,
        attempts: 1,
        lockedBy: 'lock-123',
      });

      repository.findOne.mockResolvedValue(delivery);

      const result = await service.markAsFailed(
        delivery.id,
        'lock-123',
        'Telegram request failed',
      );

      expect(result).toBe(true);

      expect(repository.findOne).toHaveBeenCalledWith({
        where: {
          id: delivery.id,
          status: NotificationStatus.PROCESSING,
          lockedBy: 'lock-123',
          lockedAt: expect.any(Object),
        },
      });

      expect(repository.update).toHaveBeenCalledWith(
        {
          id: delivery.id,
          status: NotificationStatus.PROCESSING,
          lockedBy: 'lock-123',
          lockedAt: expect.any(Object),
        },
        {
          status: NotificationStatus.FAILED,
          lastError: 'Telegram request failed',
          nextAttemptAt: expect.any(Date),
          lockedAt: null,
          lockedBy: null,
        },
      );
    });

    it('geçersiz lockId ile bildirim güncellenememeli', async () => {
      repository.findOne.mockResolvedValue(null);

      const result = await service.markAsFailed(
        'delivery-123',
        'invalid-lock',
        'Request failed',
      );

      expect(result).toBe(false);

      expect(repository.update)
        .not.toHaveBeenCalled();
    });

    it('güncelleme sırasında kilit kaybedilirse false dönmeli', async () => {
      const delivery = makeDelivery({
        status: NotificationStatus.PROCESSING,
        attempts: 1,
        lockedBy: 'lock-123',
      });

      repository.findOne.mockResolvedValue(delivery);

      // Başka bir işlem kaydın kilidini değiştirmiş olsun.
      repository.update.mockResolvedValue({
        affected: 0,
      });

      const result = await service.markAsFailed(
        delivery.id,
        'lock-123',
        'Request failed',
      );

      expect(result).toBe(false);
    });

    it('hata mesajını en fazla 1000 karakter saklamalı', async () => {
      const delivery = makeDelivery({
        status: NotificationStatus.PROCESSING,
        attempts: 1,
        lockedBy: 'lock-123',
      });

      repository.findOne.mockResolvedValue(delivery);

      const longError = 'A'.repeat(1500);

      await service.markAsFailed(
        delivery.id,
        'lock-123',
        longError,
      );

      expect(repository.update).toHaveBeenCalledWith(
        expect.any(Object),
        expect.objectContaining({
          lastError: 'A'.repeat(1000),
        }),
      );
    });

    it('veritabanı güncelleme hatasını gizlememeli', async () => {
      const delivery = makeDelivery({
        status: NotificationStatus.PROCESSING,
        attempts: 1,
        lockedBy: 'lock-123',
      });

      repository.findOne.mockResolvedValue(delivery);

      const error = new Error('Database update failed');

      repository.update.mockRejectedValueOnce(error);

      await expect(
        service.markAsFailed(
          delivery.id,
          'lock-123',
          'Request failed',
        ),
      ).rejects.toBe(error);
    });
  });

  describe('notification retry backoff', () => {

    const fixedDate = new Date(
      '2026-12-07T12:00:00Z',
    );

    beforeEach(() => {
      // Test sırasında zamanı sabitle.
      jest.useFakeTimers();
      jest.setSystemTime(fixedDate);
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it.each([
      [1, 10_000],
      [2, 20_000],
      [3, 40_000],
      [4, 80_000],
      [5, 160_000],
    ])(
      '%i. başarısız denemede retry süresi %i ms olmalı',
      async (attempts, expectedDelay) => {

        const delivery = makeDelivery({
          status: NotificationStatus.PROCESSING,
          attempts,
          lockedBy: 'lock-123',
        });

        repository.findOne.mockResolvedValue(delivery);

        await service.markAsFailed(
          delivery.id,
          'lock-123',
          'Request failed',
        );

        const expectedDate = new Date(
          fixedDate.getTime() + expectedDelay,
        );

        expect(repository.update).toHaveBeenCalledWith(
          expect.any(Object),
          expect.objectContaining({
            status: NotificationStatus.FAILED,
            nextAttemptAt: expectedDate,
          }),
        );
      },
    );

    it('retry bekleme süresi 300 saniyeyi aşmamalı', async () => {
      const delivery = makeDelivery({
        status: NotificationStatus.PROCESSING,
        attempts: 10,
        lockedBy: 'lock-123',
      });

      repository.findOne.mockResolvedValue(delivery);

      await service.markAsFailed(
        delivery.id,
        'lock-123',
        'Request failed',
      );

      expect(repository.update).toHaveBeenCalledWith(
        expect.any(Object),
        expect.objectContaining({
          nextAttemptAt: new Date(
            fixedDate.getTime() + 300_000,
          ),
        }),
      );
    });
  });

  describe('recoverExpiredLocks', () => {

    const fixedDate = new Date(
      '2026-12-07T12:00:00Z',
    );

    beforeEach(() => {
      jest.useFakeTimers();
      jest.setSystemTime(fixedDate);
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('süresi dolmuş kilitleri kurtarmalı', async () => {
      repository.update.mockResolvedValue({
        affected: 3,
      });

      const result = await service.recoverExpiredLocks();

      const expiredBefore = new Date(
        fixedDate.getTime() - 60_000,
      );

      expect(repository.update).toHaveBeenCalledWith(
        {
          status: NotificationStatus.PROCESSING,
          lockedAt: LessThanOrEqual(expiredBefore),
        },
        {
          status: NotificationStatus.FAILED,
          lockedAt: null,
          lockedBy: null,
          lastError: 'Notification processing lease expired.',
          nextAttemptAt: fixedDate,
        },
      );

      expect(result).toBe(3);
    });

    it('süresi dolmuş kilit yoksa sıfır dönmeli', async () => {
      repository.update.mockResolvedValue({
        affected: 0,
      });

      const result = await service.recoverExpiredLocks();

      expect(result).toBe(0);
    });

    it('affected değeri undefined ise sıfır dönmeli', async () => {
      repository.update.mockResolvedValue({
        affected: undefined,
      });

      const result = await service.recoverExpiredLocks();

      expect(result).toBe(0);
    });

    it('recovery sırasında veritabanı hatasını gizlememeli', async () => {
      const error = new Error('Recovery failed');

      repository.update.mockRejectedValueOnce(error);

      await expect(
        service.recoverExpiredLocks(),
      ).rejects.toBe(error);
    });
  });

  describe('renewLease', () => {

    const fixedDate = new Date(
      '2026-12-07T12:00:00Z',
    );

    beforeEach(() => {
      jest.useFakeTimers();
      jest.setSystemTime(fixedDate);
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('geçerli kilidin süresini yenilemeli', async () => {
      queryBuilder.execute.mockResolvedValue({
        affected: 1,
      });

      const result = await service.renewLease(
        'delivery-123',
        'lock-123',
      );

      expect(result).toBe(true);

      expect(queryBuilder.update)
        .toHaveBeenCalledWith(NotificationDelivery);

      expect(queryBuilder.set)
        .toHaveBeenCalledWith({
          lockedAt: fixedDate,
        });

      expect(queryBuilder.where)
        .toHaveBeenCalledWith(
          'id = :id',
          { id: 'delivery-123' },
        );

      expect(queryBuilder.andWhere)
        .toHaveBeenCalledWith(
          'status = :status',
          {
            status: NotificationStatus.PROCESSING,
          },
        );

      expect(queryBuilder.andWhere)
        .toHaveBeenCalledWith(
          'locked_by = :lockId',
          { lockId: 'lock-123' },
        );

      // Yalnızca süresi dolmamış kilit yenilenebilir.
      expect(queryBuilder.andWhere)
        .toHaveBeenCalledWith(
          'locked_at > :expiredBefore',
          {
            expiredBefore: new Date(
              fixedDate.getTime() - 60_000,
            ),
          },
        );

      expect(queryBuilder.execute)
        .toHaveBeenCalledTimes(1);
    });

    it('kilit yenilenemezse false dönmeli', async () => {
      queryBuilder.execute.mockResolvedValue({
        affected: 0,
      });

      const result = await service.renewLease(
        'delivery-123',
        'invalid-lock',
      );

      expect(result).toBe(false);
    });

    it('kilit yenileme hatasını gizlememeli', async () => {
      const error = new Error('Lease renewal failed');

      queryBuilder.execute.mockRejectedValueOnce(error);

      await expect(
        service.renewLease(
          'delivery-123',
          'lock-123',
        ),
      ).rejects.toBe(error);
    });
  });

  describe('claimDeliveriesForWorker', () => {

    const lockId = 'worker-lock-123';

    it('bildirim yoksa boş liste döndürmeli', async () => {
      jest.spyOn(service, 'claimDeliveries')
        .mockResolvedValueOnce([]);

      const result = await service.claimDeliveriesForWorker();

      expect(result).toEqual([]);
      expect(incidentRepository.find).not.toHaveBeenCalled();
    });

    it('Incident bilgilerini tek sorguda getirmeli', async () => {
      const incident = makeIncident();

      const deliveries = [
        makeDelivery({
          incidentId: incident.id,
          lockedBy: lockId,
          channel: NotificationChannel.EMAIL,
        }),
        makeDelivery({
          incidentId: incident.id,
          lockedBy: lockId,
          channel: NotificationChannel.TELEGRAM,
        }),
      ];

      jest.spyOn(service, 'claimDeliveries')
        .mockResolvedValueOnce(deliveries);

      incidentRepository.find.mockResolvedValue([incident]);

      const result = await service.claimDeliveriesForWorker();

      expect(dataSource.getRepository)
        .toHaveBeenCalledWith(Incident);

      expect(incidentRepository.find)
        .toHaveBeenCalledTimes(1);

      expect(incidentRepository.find)
        .toHaveBeenCalledWith({
          where: {
            id: In([incident.id]),
          },
        });

      expect(result).toHaveLength(2);
    });

    it('bildirim bilgilerini doğru eşlemeli', async () => {
      const incident = makeIncident();

      const delivery = makeDelivery({
        incidentId: incident.id,
        lockedBy: lockId,
        attempts: 2,
      });

      jest.spyOn(service, 'claimDeliveries')
        .mockResolvedValueOnce([delivery]);

      incidentRepository.find.mockResolvedValue([incident]);

      const result = await service.claimDeliveriesForWorker();

      expect(result[0]).toMatchObject({
        id: delivery.id,
        incidentId: incident.id,
        eventType: delivery.eventType,
        channel: delivery.channel,
        lockId,
        attempts: 2,
        incident: {
          id: incident.id,
          title: incident.title,
          description: incident.description,
          sourceService: incident.sourceService,
          severity: incident.severity,
          alertName: incident.alertName,
          alertStartsAt: incident.alertStartsAt,
          createdAt: incident.createdAt,
        },
      });
    });

    it('OPENED bildirimi için status open olmalı', async () => {
      const incident = makeIncident({
        status: IncidentStatus.OPEN,
      });

      const delivery = makeDelivery({
        incidentId: incident.id,
        eventType: NotificationEventType.OPENED,
        lockedBy: lockId,
      });

      jest.spyOn(service, 'claimDeliveries')
        .mockResolvedValueOnce([delivery]);

      incidentRepository.find.mockResolvedValue([incident]);

      const result = await service.claimDeliveriesForWorker();

      expect(result[0].incident.status)
        .toBe(IncidentStatus.OPEN);

      expect(result[0].incident.resolvedAt).toBeNull();
    });

    it('Incident çözülmüş olsa bile OPENED bildirimi open kalmalı', async () => {
      const incident = makeIncident({
        status: IncidentStatus.RESOLVED,
        resolvedAt: new Date(),
      });

      const delivery = makeDelivery({
        incidentId: incident.id,
        eventType: NotificationEventType.OPENED,
        lockedBy: lockId,
      });

      jest.spyOn(service, 'claimDeliveries')
        .mockResolvedValueOnce([delivery]);

      incidentRepository.find.mockResolvedValue([incident]);

      const result = await service.claimDeliveriesForWorker();

      expect(result[0].incident.status)
        .toBe(IncidentStatus.OPEN);

      expect(result[0].incident.resolvedAt).toBeNull();
    });

    it('RESOLVED bildirimi çözüm tarihini içermeli', async () => {
      const resolvedAt = new Date();

      const incident = makeIncident({
        status: IncidentStatus.RESOLVED,
        resolvedAt,
      });

      const delivery = makeDelivery({
        incidentId: incident.id,
        eventType: NotificationEventType.RESOLVED,
        lockedBy: lockId,
      });

      jest.spyOn(service, 'claimDeliveries')
        .mockResolvedValueOnce([delivery]);

      incidentRepository.find.mockResolvedValue([incident]);

      const result = await service.claimDeliveriesForWorker();

      expect(result[0].incident.status)
        .toBe(IncidentStatus.RESOLVED);

      expect(result[0].incident.resolvedAt)
        .toEqual(resolvedAt);
    });

    it('Incident bulunamazsa hata fırlatmalı', async () => {
      const delivery = makeDelivery({
        lockedBy: lockId,
      });

      jest.spyOn(service, 'claimDeliveries')
        .mockResolvedValueOnce([delivery]);

      incidentRepository.find.mockResolvedValue([]);

      await expect(service.claimDeliveriesForWorker())
        .rejects.toThrow('Invalid notification delivery data');
    });

    it('kilit kimliği yoksa hata fırlatmalı', async () => {
      const incident = makeIncident();

      const delivery = makeDelivery({
        incidentId: incident.id,
        lockedBy: null,
      });

      jest.spyOn(service, 'claimDeliveries')
        .mockResolvedValueOnce([delivery]);

      incidentRepository.find.mockResolvedValue([incident]);

      await expect(service.claimDeliveriesForWorker())
        .rejects.toThrow('Invalid notification delivery data');
    });

    it('claim işlemi başarısızsa hatayı iletmeli', async () => {
      jest.spyOn(service, 'claimDeliveries')
        .mockRejectedValueOnce(new Error('Claim failed'));

      await expect(service.claimDeliveriesForWorker())
        .rejects.toThrow('Claim failed');

      expect(incidentRepository.find).not.toHaveBeenCalled();
    });

    it('Incident sorgusu başarısızsa hatayı iletmeli', async () => {
      const delivery = makeDelivery({
        lockedBy: lockId,
      });

      jest.spyOn(service, 'claimDeliveries')
        .mockResolvedValueOnce([delivery]);

      incidentRepository.find.mockRejectedValue(
        new Error('Database error'),
      );

      await expect(service.claimDeliveriesForWorker())
        .rejects.toThrow('Database error');
    });
  });

  describe('ordering and channel independence checks', () => {
    it('resolved bildirimi için açılış bildirimini bekleyen SQL kuralını eklemeli', async () => {
      await service.claimDeliveries();

      const sqlCall = queryBuilder.andWhere.mock.calls.find(
        ([clause]) =>
          typeof clause === 'string' &&
          clause.includes('delivery.event_type <> :resolvedEvent'),
      );

      expect(sqlCall).toBeDefined();
      expect(sqlCall?.[1]).toEqual({
        resolvedEvent: NotificationEventType.RESOLVED,
        openedEvent: NotificationEventType.OPENED,
        blockingStatuses: [
          NotificationStatus.PENDING,
          NotificationStatus.PROCESSING,
        ],
        failedStatus: NotificationStatus.FAILED,
      });
    });
  });
});