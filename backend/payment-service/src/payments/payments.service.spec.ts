
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { HttpService } from '@nestjs/axios';
import { ConfigService } from '@nestjs/config';
import { PaymentProcessResult } from './dto/process-payment.dto';
import {
  Logger,
  BadRequestException,
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { AxiosError, AxiosHeaders } from 'axios';
import { of, throwError } from 'rxjs';

import { IncidentClientService } from '../incident-client/incident-client.service';

import { PaymentsService } from './payments.service';
import { Payment, PaymentStatus } from './entities/payment.entity';

import { DataSource, QueryFailedError, getMetadataArgsStorage } from 'typeorm';
import { MetricsService } from '../metrics/metrics.service';
import {
  OutboxEvent,
  OutboxStatus,
} from '../outbox/entities/outbox-event.entity';

describe('PaymentsService', () => {
  let service: PaymentsService;

  const userId = '550e8400-e29b-41d4-a716-446655440000';
  const orderId = '550e8400-e29b-41d4-a716-446655440001';
  const token = 'test-token';

  const dto = {
    orderId,
    amount: 250,
    currency: 'TRY',
  };

  const order = {
    id: orderId,
    userId,
    totalAmount: '250.00',
    currency: 'TRY',
    status: 'confirmed',
  };

  const payment = {
    id: '550e8400-e29b-41d4-a716-446655440002',
    orderId,
    userId,
    amount: '250.00',
    currency: 'TRY',
    status: PaymentStatus.PENDING,
    failureReason: null,
  };

  const queryBuilder = {
    update: jest.fn().mockReturnThis(),
    set: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    execute: jest.fn(),
  };

  const repository = {
    create: jest.fn(),
    save: jest.fn(),
    findOne: jest.fn(),
    createQueryBuilder: jest.fn(() => queryBuilder),
  };

  const httpService = {
    get: jest.fn(),
  };

  const configService = {
    getOrThrow: jest.fn(),
  };

  const mockOrderResponse = (data: unknown) => {
    httpService.get.mockReturnValue(
      of({ data, status: 200, statusText: 'OK', headers: {}, config: {} }),
    );
  };

  const incidentClientService = {
    createIncident: jest.fn(),
  };

  const manager = {
    createQueryBuilder: jest.fn(),
    findOne: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
  };

  const dataSource = {
    transaction: jest.fn(),
  };

  const metricsService = {
    incrementPaymentsCreated: jest.fn(),
    incrementPaymentsProcessed: jest.fn(),
    incrementOutboxEventsCreated: jest.fn(),
  };


  beforeEach(async () => {
    jest.resetAllMocks();

    // Transaction callback'ini çalıştır
    dataSource.transaction.mockImplementation(
      async (callback) => callback(manager),
    );

    // Manager mockları
    manager.createQueryBuilder.mockReturnValue(queryBuilder);
    manager.findOne.mockResolvedValue(null);
    manager.create.mockImplementation((_entity, data) => data);
    manager.save.mockImplementation(async (_entity, data) => data);

    incidentClientService.createIncident.mockResolvedValue(undefined);

    repository.createQueryBuilder.mockReturnValue(queryBuilder);
    repository.findOne.mockResolvedValue(null);

    queryBuilder.update.mockReturnThis();
    queryBuilder.set.mockReturnThis();
    queryBuilder.where.mockReturnThis();
    queryBuilder.andWhere.mockReturnThis();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PaymentsService,
        {
          provide: getRepositoryToken(Payment),
          useValue: repository,
        },
        {
          provide: HttpService,
          useValue: httpService,
        },
        {
          provide: ConfigService,
          useValue: configService,
        },
        {
          provide: DataSource,
          useValue: dataSource,
        },
        {
          provide: IncidentClientService,
          useValue: incidentClientService,
        },
        {
          provide: MetricsService,
          useValue: metricsService,
        },
      ],
    }).compile();

    service = module.get<PaymentsService>(PaymentsService);

    configService.getOrThrow.mockReturnValue('http://localhost:3002');

    repository.create.mockReturnValue(payment);
    repository.save.mockResolvedValue(payment);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });
  it('PaymentsService tanımlanmalı', () => {
    expect(service).toBeDefined();
  });

  it('onaylanmış sipariş için ödeme oluşturmalı', async () => {
    mockOrderResponse(order);

    const result = await service.create(dto, userId, token);

    expect(httpService.get).toHaveBeenCalledWith(
      `http://localhost:3002/orders/${orderId}`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
        },
        timeout: 5000,
      },
    );

    expect(repository.create).toHaveBeenCalledWith({
      orderId,
      userId,
      amount: '250.00',
      currency: 'TRY',
      status: PaymentStatus.PENDING,
      failureReason: null,
    });

    expect(repository.save).toHaveBeenCalled();
    expect(result).toEqual(payment);

    // Yeni ödeme başarıyla kaydedildiğinde sayaç artmalı.
    expect(
      metricsService.incrementPaymentsCreated,
    ).toHaveBeenCalledTimes(1);
  });

  it('onaylanmamış siparişi reddetmeli', async () => {
    mockOrderResponse({
      ...order,
      status: 'pending',
    });

    await expect(
      service.create(dto, userId, token),
    ).rejects.toThrow(ConflictException);

    expect(repository.save).not.toHaveBeenCalled();
  });

  it('mevcut ödemeyi tekrar döndürmeli ve metriği artırmamalı', async () => {
    // Daha önce oluşturulmuş ödeme kaydını simüle et.
    const existingPayment = {
      id: 'payment-id',
      orderId: dto.orderId,
      userId,
      amount: dto.amount.toFixed(2),
      currency: dto.currency?.toUpperCase() ?? 'TRY',
      status: PaymentStatus.PENDING,
      failureReason: null,
    };

    repository.findOne.mockResolvedValueOnce(existingPayment);

    const result = await service.create(dto, userId, token);

    // Mevcut ödeme kaydı döndürülmeli.
    expect(result).toEqual(existingPayment);

    // Yeni ödeme kaydedilmemeli.
    expect(repository.save).not.toHaveBeenCalled();

    // Yeni ödeme oluşturulmadığı için sayaç artmamalı.
    expect(
      metricsService.incrementPaymentsCreated,
    ).not.toHaveBeenCalled();
  });

  it('mevcut ödeme başka kullanıcıya aitse NotFoundException, tutar/para birimi uyuşmazsa ConflictException fırlatmalı', async () => {
    repository.findOne.mockResolvedValueOnce({
      ...payment,
      userId: 'other-user-id',
    });

    await expect(service.create(dto, userId, token)).rejects.toThrow(
      NotFoundException,
    );

    repository.findOne.mockResolvedValueOnce({
      ...payment,
      userId,
      amount: '999.00',
    });

    await expect(service.create(dto, userId, token)).rejects.toThrow(
      ConflictException,
    );
  });

  it('save sırasında 23505 unique hatası oluşursa mevcut kaydı döndürmeli veya yoksa ConflictException fırlatmalı', async () => {
    mockOrderResponse(order);

    const uniqueError = new QueryFailedError(
      'INSERT INTO payments ...',
      [],
      Object.assign(new Error('duplicate key'), { code: '23505' }),
    );

    repository.save.mockRejectedValueOnce(uniqueError);
    repository.findOne
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(payment);

    const recovered = await service.create(dto, userId, token);
    expect(recovered).toEqual(payment);
    expect(metricsService.incrementPaymentsCreated).not.toHaveBeenCalled();

    // Eşzamanlı kayıt henüz görünmüyorsa ConflictException fırlatmalı.
    mockOrderResponse(order);
    repository.save.mockRejectedValueOnce(uniqueError);
    repository.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce(null);

    await expect(service.create(dto, userId, token)).rejects.toThrow(
      ConflictException,
    );
  });

  it('23505 dışındaki veritabanı hatalarını olduğu gibi fırlatmalı', async () => {
    mockOrderResponse(order);
    const dbError = new Error('Unexpected DB error');
    repository.save.mockRejectedValueOnce(dbError);

    await expect(service.create(dto, userId, token)).rejects.toBe(dbError);
  });

  it('yanlış ödeme tutarını reddetmeli', async () => {
    mockOrderResponse(order);

    await expect(
      service.create(
        { ...dto, amount: 100 },
        userId,
        token,
      ),
    ).rejects.toThrow(BadRequestException);

    expect(repository.save).not.toHaveBeenCalled();
  });

  it('farklı para birimini reddetmeli', async () => {
    mockOrderResponse(order);

    await expect(
      service.create(
        { ...dto, currency: 'USD' },
        userId,
        token,
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('başkasının siparişini reddetmeli', async () => {
    mockOrderResponse({
      ...order,
      userId: '550e8400-e29b-41d4-a716-446655440099',
    });

    await expect(
      service.create(dto, userId, token),
    ).rejects.toThrow('Sipariş bulunamadı');

    // Yetkisiz istek hiçbir ödeme kaydı oluşturmamalı.
    expect(repository.create).not.toHaveBeenCalled();
    expect(repository.save).not.toHaveBeenCalled();

    expect(
      metricsService.incrementPaymentsCreated,
    ).not.toHaveBeenCalled();

    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('başka kullanıcıya ait mevcut ödemenin varlığını gizlemeli', async () => {
    repository.findOne.mockResolvedValueOnce({
      ...payment,
      userId: '550e8400-e29b-41d4-a716-446655440099',
    });

    await expect(
      service.create(dto, userId, token),
    ).rejects.toThrow('Sipariş bulunamadı');

    expect(repository.create).not.toHaveBeenCalled();
    expect(repository.save).not.toHaveBeenCalled();
    expect(httpService.get).not.toHaveBeenCalled();

    expect(
      metricsService.incrementPaymentsCreated,
    ).not.toHaveBeenCalled();
  });

  it('23505 sonrasında bulunan ödeme başka kullanıcıya aitse reddetmeli', async () => {
    mockOrderResponse(order);

    const uniqueError = new QueryFailedError(
      'INSERT INTO payments ...',
      [],
      Object.assign(new Error('duplicate key'), {
        code: '23505',
      }),
    );

    repository.save.mockRejectedValueOnce(uniqueError);

    // İlk sorguda ödeme yok, ikinci sorguda farklı kullanıcıya ait kayıt var.
    repository.findOne
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        ...payment,
        userId: '550e8400-e29b-41d4-a716-446655440099',
      });

    await expect(
      service.create(dto, userId, token),
    ).rejects.toThrow('Sipariş bulunamadı');

    expect(repository.findOne).toHaveBeenCalledTimes(2);
    expect(repository.save).toHaveBeenCalledTimes(1);

    expect(
      metricsService.incrementPaymentsCreated,
    ).not.toHaveBeenCalled();

    expect(manager.save).not.toHaveBeenCalled();
  });

  it('Order Service 404 dönerse NotFoundException fırlatmalı', async () => {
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
        config: { headers: new AxiosHeaders() },
      },
    );

    httpService.get.mockReturnValue(
      throwError(() => error),
    );

    await expect(
      service.create(dto, userId, token),
    ).rejects.toThrow(NotFoundException);
  });

  it('Order Service erişilemezse 503 fırlatmalı', async () => {
    httpService.get.mockReturnValue(
      throwError(() => new Error('Connection refused')),
    );

    await expect(
      service.create(dto, userId, token),
    ).rejects.toThrow(ServiceUnavailableException);

    expect(repository.save).not.toHaveBeenCalled();
    // Ödeme oluşturulamadığı için sayaç artmamalı.
    expect(
      metricsService.incrementPaymentsCreated,
    ).not.toHaveBeenCalled();
  });

  it('Order Service timeout olursa 503 fırlatmalı', async () => {
    const error = new AxiosError(
      'timeout of 5000ms exceeded',
      'ECONNABORTED',
    );

    httpService.get.mockReturnValue(
      throwError(() => error),
    );

    await expect(
      service.create(dto, userId, token),
    ).rejects.toThrow(
      'Order Service yanıt süresi aşıldı',
    );

    expect(httpService.get).toHaveBeenCalledWith(
      `http://localhost:3002/orders/${orderId}`,
      expect.objectContaining({
        timeout: 5000,
      }),
    );

    expect(repository.save).not.toHaveBeenCalled();
  });

  it('Order Service 500 dönerse 503 fırlatmalı', async () => {
    const error = new AxiosError(
      'Internal Server Error',
      'ERR_BAD_RESPONSE',
      { headers: new AxiosHeaders() },
      {},
      {
        data: {},
        status: 500,
        statusText: 'Internal Server Error',
        headers: {},
        config: { headers: new AxiosHeaders() },
      },
    );

    httpService.get.mockReturnValue(
      throwError(() => error),
    );

    await expect(
      service.create(dto, userId, token),
    ).rejects.toThrow(
      'Order Service geçici olarak kullanılamıyor',
    );

    expect(repository.save).not.toHaveBeenCalled();
  });

  it.each([401, 403])(
    'Order Service %i dönerse 503 fırlatmalı',
    async (status) => {
      const error = new AxiosError(
        'Authorization Error',
        'ERR_BAD_RESPONSE',
        { headers: new AxiosHeaders() },
        {},
        {
          data: {},
          status,
          statusText: 'Authorization Error',
          headers: {},
          config: { headers: new AxiosHeaders() },
        },
      );

      httpService.get.mockReturnValue(
        throwError(() => error),
      );

      await expect(
        service.create(dto, userId, token),
      ).rejects.toThrow(
        'Order Service kimlik doğrulaması başarısız',
      );

      expect(repository.save).not.toHaveBeenCalled();
    },
  );


  describe('structured logging', () => {

    it('başarılı Order Service isteğini loglamalı', async () => {
      const logSpy = jest
        .spyOn(Logger.prototype, 'log')
        .mockImplementation(() => { });

      mockOrderResponse(order);

      await service.create(dto, userId, token);

      expect(logSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          sourceService: 'payment-service',
          targetService: 'order-service',
          operation: 'getOrder',
          orderId,
          event: 'request_started',
        }),
      );

      expect(logSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          sourceService: 'payment-service',
          targetService: 'order-service',
          operation: 'getOrder',
          orderId,
          event: 'request_completed',
          statusCode: 200,
          durationMs: expect.any(Number),
        }),
      );
    });

    it('başarısız Order Service isteğini loglamalı', async () => {
      const errorSpy = jest
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => { });

      const error = new AxiosError(
        'Connection refused',
        'ECONNREFUSED',
      );

      httpService.get.mockReturnValue(
        throwError(() => error),
      );

      await expect(
        service.create(dto, userId, token),
      ).rejects.toThrow(ServiceUnavailableException);

      expect(errorSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          sourceService: 'payment-service',
          targetService: 'order-service',
          operation: 'getOrder',
          orderId,
          event: 'request_failed',
          upstreamStatusCode: null,
          errorCode: 'ECONNREFUSED',
          durationMs: expect.any(Number),
        }),
      );
    });

    it('JWT tokenını başarılı ve başarısız isteklerde loglamamalı', async () => {
      const logSpy = jest
        .spyOn(Logger.prototype, 'log')
        .mockImplementation(() => { });

      const errorSpy = jest
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => { });

      const warnSpy = jest
        .spyOn(Logger.prototype, 'warn')
        .mockImplementation(() => { });

      // Başarılı istek
      mockOrderResponse(order);

      await service.create(dto, userId, token);

      // Başarısız istek
      const error = new AxiosError(
        'Connection refused',
        'ECONNREFUSED',
        {
          headers: new AxiosHeaders({
            Authorization: `Bearer ${token}`,
          }),
        },
      );

      httpService.get.mockReturnValue(
        throwError(() => error),
      );

      await expect(
        service.create(dto, userId, token),
      ).rejects.toThrow(ServiceUnavailableException);

      const allLogs = JSON.stringify([
        ...logSpy.mock.calls,
        ...errorSpy.mock.calls,
        ...warnSpy.mock.calls,
      ]);

      expect(logSpy).toHaveBeenCalled();
      expect(errorSpy).toHaveBeenCalled();

      expect(allLogs).not.toContain(token);
      expect(allLogs).not.toContain('Authorization');
    });

  });

  describe('process', () => {
    const paymentId = '814a46a4-fc51-4edb-ad2a-234712bb6f02';

    it('bekleyen ödemeyi başarılı sonuçlandırmalı', async () => {
      const updatedPayment = {
        ...payment,
        id: paymentId,
        status: PaymentStatus.SUCCESS,
        failureReason: null,
      };

      queryBuilder.execute.mockResolvedValue({ affected: 1 });
      manager.findOne.mockResolvedValue(updatedPayment);

      const result = await service.process(paymentId, userId, {
        result: PaymentProcessResult.SUCCESS,
      });

      expect(result.status).toBe(PaymentStatus.SUCCESS);
      expect(queryBuilder.execute).toHaveBeenCalled();
      expect(manager.findOne).toHaveBeenCalled();
      // Başarılı ödeme sayacı bir kez artırılmalı.
      expect(
        metricsService.incrementPaymentsProcessed,
      ).toHaveBeenCalledTimes(1);

      expect(
        metricsService.incrementPaymentsProcessed,
      ).toHaveBeenCalledWith('success');

      // Başarılı ödeme için Outbox event sayacı artmamalı.
      expect(
        metricsService.incrementOutboxEventsCreated,
      ).not.toHaveBeenCalled();
    });

    it('bekleyen ödemeyi başarısız sonuçlandırmalı ve outbox oluşturmalı', async () => {
      // Bekleyen ödemenin güncellenmesini simüle et.
      queryBuilder.execute.mockResolvedValue({ affected: 1 });

      const failedPayment = {
        ...payment,
        id: paymentId,
        status: PaymentStatus.FAILED,
        failureReason: 'Test ödeme hatası',
      };

      manager.findOne.mockResolvedValue(failedPayment);

      // Oluşturulan Outbox nesnesini döndür.
      manager.create.mockImplementation(
        (_entity, data) => data,
      );

      manager.save.mockResolvedValue({});

      const before = Date.now();
      const result = await service.process(paymentId, userId, {
        result: PaymentProcessResult.FAILED,
        failureReason: 'Test ödeme hatası',
      });
      const after = Date.now();

      expect(result.status).toBe(PaymentStatus.FAILED);

      // Outbox event oluşturulduğunu doğrula.
      expect(manager.create).toHaveBeenCalledWith(
        OutboxEvent,
        expect.objectContaining({
          eventType: 'payment.failed',
          aggregateId: paymentId,
          status: OutboxStatus.PENDING,
          attempts: 0,
          nextAttemptAt: expect.any(Date),
          sentAt: null,
        }),
      );

      const createdOutbox = manager.create.mock.calls[0][1] as {
        nextAttemptAt: Date;
      };
      expect(createdOutbox.nextAttemptAt.getTime()).toBeGreaterThanOrEqual(
        before,
      );
      expect(createdOutbox.nextAttemptAt.getTime()).toBeLessThanOrEqual(
        after,
      );

      // Outbox event kaydedilmiş olmalı.
      expect(manager.save).toHaveBeenCalledWith(
        OutboxEvent,
        expect.objectContaining({
          eventType: 'payment.failed',
          aggregateId: paymentId,
        }),
      );

      // Başarısız ödeme metriği artırılmalı.
      expect(
        metricsService.incrementPaymentsProcessed,
      ).toHaveBeenCalledTimes(1);

      expect(
        metricsService.incrementPaymentsProcessed,
      ).toHaveBeenCalledWith('failed');

      // Outbox oluşturma metriği artırılmalı.
      expect(
        metricsService.incrementOutboxEventsCreated,
      ).toHaveBeenCalledTimes(1);
    });

    it('zaten sonuçlandırılmış ödemeyi tekrar işlememeli', async () => {
      queryBuilder.execute.mockResolvedValue({ affected: 0 });

      manager.findOne.mockResolvedValue({
        ...payment,
        id: paymentId,
        status: PaymentStatus.SUCCESS,
      });

      await expect(
        service.process(paymentId, userId, {
          result: PaymentProcessResult.FAILED,
          failureReason: 'Test hatası',
        }),
      ).rejects.toThrow(ConflictException);

      // Ödeme tekrar işlenmediği için sayaç artmamalı.
      expect(
        metricsService.incrementPaymentsProcessed,
      ).not.toHaveBeenCalled();

      // Outbox event oluşturulmadığı için sayaç artmamalı.
      expect(
        metricsService.incrementOutboxEventsCreated,
      ).not.toHaveBeenCalled();
    });

    it.each([
      PaymentProcessResult.SUCCESS,
      PaymentProcessResult.FAILED,
    ])(
      'başka kullanıcıya ait ödemeyi %s olarak işlememeli',
      async (result) => {
        queryBuilder.execute.mockResolvedValue({ affected: 0 });
        manager.findOne.mockResolvedValue(null);

        await expect(
          service.process(paymentId, userId, {
            result,
            failureReason: 'Yetkisiz işlem testi',
          }),
        ).rejects.toThrow(NotFoundException);

        // UPDATE sorgusunda kaynak sahipliği zorunlu olmalı.
        expect(queryBuilder.where).toHaveBeenCalledWith(
          'id = :paymentId',
          { paymentId },
        );

        expect(queryBuilder.andWhere).toHaveBeenCalledWith(
          'user_id = :userId',
          { userId },
        );

        expect(queryBuilder.andWhere).toHaveBeenCalledWith(
          'status = :pending',
          { pending: PaymentStatus.PENDING },
        );

        // İkinci sorguda da sahiplik kontrolü yapılmalı.
        expect(manager.findOne).toHaveBeenCalledWith(
          Payment,
          {
            where: {
              id: paymentId,
              userId,
            },
          },
        );

        // Yetkisiz işlem outbox veya incident oluşturmamalı.
        expect(manager.create).not.toHaveBeenCalled();
        expect(manager.save).not.toHaveBeenCalled();

        expect(
          incidentClientService.createIncident,
        ).not.toHaveBeenCalled();

        expect(
          metricsService.incrementPaymentsProcessed,
        ).not.toHaveBeenCalled();

        expect(
          metricsService.incrementOutboxEventsCreated,
        ).not.toHaveBeenCalled();
      },
    );

    it('güncelleme sonrası ödeme kaydı okunamazsa NotFoundException fırlatmalı', async () => {
      queryBuilder.execute.mockResolvedValue({ affected: 1 });
      manager.findOne.mockResolvedValue(null);

      await expect(
        service.process(paymentId, userId, {
          result: PaymentProcessResult.SUCCESS,
        }),
      ).rejects.toThrow(NotFoundException);
    });

    it('outbox kaydı başarısız olursa transaction rollback edilmeli ve metrikler artmamalı', async () => {
      queryBuilder.execute.mockResolvedValue({ affected: 1 });
      manager.findOne.mockResolvedValue({
        ...payment,
        id: paymentId,
        status: PaymentStatus.FAILED,
        failureReason: 'Kart reddedildi',
      });
      const outboxSaveError = new Error('Outbox insert failed');
      manager.save.mockRejectedValueOnce(outboxSaveError);

      await expect(
        service.process(paymentId, userId, {
          result: PaymentProcessResult.FAILED,
          failureReason: 'Kart reddedildi',
        }),
      ).rejects.toBe(outboxSaveError);

      expect(
        metricsService.incrementPaymentsProcessed,
      ).not.toHaveBeenCalled();
      expect(
        metricsService.incrementOutboxEventsCreated,
      ).not.toHaveBeenCalled();
    });
  });
  it('should not increment metrics when transaction fails', async () => {
    // Transaction hatasını simüle et.
    const error = new Error('Transaction failed');

    dataSource.transaction.mockRejectedValueOnce(error);

    await expect(
      service.process('payment-id', 'user-id', {
        result: PaymentProcessResult.FAILED,
        failureReason: 'Test transaction failure',
      }),
    ).rejects.toBe(error);

    // Transaction başarısızsa metrikler artırılmamalı.
    expect(
      metricsService.incrementPaymentsProcessed,
    ).not.toHaveBeenCalled();

    expect(
      metricsService.incrementOutboxEventsCreated,
    ).not.toHaveBeenCalled();
  });

  it('Payment tarih kolonları timestamptz olarak tanımlanmalı', () => {
    const columns = getMetadataArgsStorage().columns.filter(
      (col) => col.target === Payment,
    );

    const byProperty = new Map(
      columns.map((col) => [col.propertyName, col]),
    );

    expect(byProperty.get('createdAt')?.options).toEqual(
      expect.objectContaining({
        name: 'created_at',
        type: 'timestamptz',
      }),
    );

    expect(byProperty.get('updatedAt')?.options).toEqual(
      expect.objectContaining({
        name: 'updated_at',
        type: 'timestamptz',
      }),
    );
  });
});
