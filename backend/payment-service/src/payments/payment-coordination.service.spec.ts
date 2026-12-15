import { HttpService } from '@nestjs/axios';
import {
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { AxiosError } from 'axios';
import { of, throwError } from 'rxjs';
import { DataSource } from 'typeorm';
import { OutboxEvent } from '../outbox/entities/outbox-event.entity';
import { PaymentProcessResult } from './dto/process-payment.dto';
import {
  Payment,
  PaymentProcessingState,
  PaymentStatus,
} from './entities/payment.entity';
import { PaymentCoordinationService } from './payment-coordination.service';

describe('PaymentCoordinationService', () => {
  let service: PaymentCoordinationService;

  const queryBuilder = {
    update: jest.fn().mockReturnThis(),
    set: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    returning: jest.fn().mockReturnThis(),
    execute: jest.fn(),
  };

  const repository = {
    findOne: jest.fn(),
    createQueryBuilder: jest.fn(() => queryBuilder),
  };

  const httpService = {
    post: jest.fn(),
  };

  const configService = {
    getOrThrow: jest.fn((key: string) => {
      if (key === 'ORDER_SERVICE_URL') return 'http://localhost:3002';
      if (key === 'INTERNAL_SERVICE_KEY') return 'internal-secret-key-32-chars-min';
      return '';
    }),
  };

  const mockDataSource = {
    transaction: jest.fn(),
  };

  const paymentId = '11111111-1111-4111-8111-111111111111';
  const orderId = '22222222-2222-4222-8222-222222222222';
  const userId = '33333333-3333-4333-8333-333333333333';

  function makePayment(overrides: Partial<Payment> = {}): Payment {
    return {
      id: paymentId,
      orderId,
      userId,
      amount: '150.00',
      currency: 'TRY',
      status: PaymentStatus.PENDING,
      failureReason: null,
      processingState: PaymentProcessingState.NONE,
      processingResult: null,
      processingFailureReason: null,
      recoveryAttempts: 0,
      recoveryNextAttemptAt: null,
      recoveryLockedAt: null,
      recoveryLockedBy: null,
      recoveryLastError: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      ...overrides,
    };
  }

  beforeEach(async () => {
    jest.clearAllMocks();
    repository.createQueryBuilder.mockReturnValue(queryBuilder);
    queryBuilder.update.mockReturnThis();
    queryBuilder.set.mockReturnThis();
    queryBuilder.where.mockReturnThis();
    queryBuilder.andWhere.mockReturnThis();
    queryBuilder.returning.mockReturnThis();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PaymentCoordinationService,
        { provide: getRepositoryToken(Payment), useValue: repository },
        { provide: HttpService, useValue: httpService },
        { provide: ConfigService, useValue: configService },
        { provide: DataSource, useValue: mockDataSource },
      ],
    }).compile();

    service = module.get<PaymentCoordinationService>(PaymentCoordinationService);
  });

  it('acquireProcessingIntent none -> reserving geçişini atomik yapmalı', async () => {
    const reserving = makePayment({
      processingState: PaymentProcessingState.RESERVING,
      processingResult: PaymentProcessResult.SUCCESS,
    });
    queryBuilder.execute.mockResolvedValue({ affected: 1 });
    repository.findOne.mockResolvedValue(reserving);

    const result = await service.acquireProcessingIntent(paymentId, userId, {
      result: PaymentProcessResult.SUCCESS,
    });

    expect(result.processingState).toBe(PaymentProcessingState.RESERVING);
    expect(result.processingResult).toBe(PaymentProcessResult.SUCCESS);
  });

  it('acquireProcessingIntent çakışan işleme sonucunu 409 ile reddetmeli', async () => {
    queryBuilder.execute.mockResolvedValue({ affected: 0 });
    repository.findOne.mockResolvedValue(
      makePayment({
        processingState: PaymentProcessingState.RESERVING,
        processingResult: PaymentProcessResult.SUCCESS,
      }),
    );

    await expect(
      service.acquireProcessingIntent(paymentId, userId, {
        result: PaymentProcessResult.FAILED,
        failureReason: 'Yetersiz bakiye',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('acquireProcessingIntent terk edilmiş işlemi 409 ile reddetmeli', async () => {
    queryBuilder.execute.mockResolvedValue({ affected: 0 });
    repository.findOne.mockResolvedValue(
      makePayment({ processingState: PaymentProcessingState.ABANDONED }),
    );

    await expect(
      service.acquireProcessingIntent(paymentId, userId, {
        result: PaymentProcessResult.SUCCESS,
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('acquireProcessingIntent yabancı/olmayan ödeme için 404 fırlatmalı', async () => {
    queryBuilder.execute.mockResolvedValue({ affected: 0 });
    repository.findOne.mockResolvedValue(null);

    await expect(
      service.acquireProcessingIntent(paymentId, userId, {
        result: PaymentProcessResult.SUCCESS,
      }),
    ).rejects.toThrow(NotFoundException);
  });

  it('reserveOrderForPayment doğru URL, body ve X-Service-Key başlığıyla istek atmalı', async () => {
    httpService.post.mockReturnValue(
      of({
        data: {
          id: orderId,
          userId,
          status: 'confirmed',
          paymentReservationId: paymentId,
        },
        status: 200,
      }),
    );

    await service.reserveOrderForPayment(makePayment());

    expect(httpService.post).toHaveBeenCalledWith(
      `http://localhost:3002/internal/orders/${orderId}/reserve-payment`,
      { paymentId, userId },
      expect.objectContaining({
        headers: { 'X-Service-Key': 'internal-secret-key-32-chars-min' },
        timeout: 5000,
      }),
    );
  });

  it('reserveOrderForPayment timeout ve 409 hatalarını doğru eşlemeli', async () => {
    httpService.post.mockReturnValueOnce(
      throwError(() => new AxiosError('timeout', 'ECONNABORTED')),
    );
    await expect(
      service.reserveOrderForPayment(makePayment()),
    ).rejects.toThrow(ServiceUnavailableException);

    const conflictErr = new AxiosError('Conflict', 'ERR_BAD_REQUEST', undefined, undefined, {
      status: 409,
      statusText: 'Conflict',
      headers: {},
      config: {} as never,
      data: { statusCode: 409, message: 'Sipariş uygun değil' },
    });
    httpService.post.mockReturnValueOnce(throwError(() => conflictErr));
    await expect(
      service.reserveOrderForPayment(makePayment()),
    ).rejects.toThrow(ConflictException);
  });

  it('belirsiz (JSON sözleşmesi olmayan) uzak 409 yanıtını ServiceUnavailableException olarak eşlemeli', async () => {
    const ambiguous409 = new AxiosError('Conflict', 'ERR_BAD_REQUEST', undefined, undefined, {
      status: 409,
      statusText: 'Conflict',
      headers: {},
      config: {} as never,
      data: '<html>Gateway Conflict</html>',
    });
    httpService.post.mockReturnValueOnce(throwError(() => ambiguous409));
    await expect(
      service.reserveOrderForPayment(makePayment()),
    ).rejects.toThrow(ServiceUnavailableException);
  });

  it('geçersiz sipariş durumuna sahip rezervasyon yanıtını reddetmeli', async () => {
    httpService.post.mockReturnValueOnce(
      of({
        data: {
          id: orderId,
          userId,
          status: 'cancelled',
          paymentReservationId: paymentId,
        },
        status: 200,
        statusText: 'OK',
        headers: {},
        config: {},
      }),
    );

    await expect(
      service.reserveOrderForPayment(makePayment()),
    ).rejects.toThrow(ServiceUnavailableException);
  });

  it('finalizeCoordinatedPayment geçersiz processingResult durumunda outbox oluşturmadan reddetmeli', async () => {
    const manager = {
      findOne: jest.fn().mockResolvedValueOnce(
        makePayment({
          processingState: PaymentProcessingState.RESERVED,
          processingResult: 'invalid_result',
        }),
      ),
      save: jest.fn(),
    };
    mockDataSource.transaction.mockImplementationOnce(async (cb) => cb(manager));

    await expect(
      service.finalizeCoordinatedPayment(paymentId, userId),
    ).rejects.toThrow(ConflictException);
    expect(manager.save).not.toHaveBeenCalled();
  });

  it('finalizeCoordinatedPayment failed niyetinde hata nedeni eksikse reddetmeli', async () => {
    const manager = {
      findOne: jest.fn().mockResolvedValueOnce(
        makePayment({
          processingState: PaymentProcessingState.RESERVED,
          processingResult: PaymentProcessResult.FAILED,
          processingFailureReason: '   ',
        }),
      ),
      save: jest.fn(),
    };
    mockDataSource.transaction.mockImplementationOnce(async (cb) => cb(manager));

    await expect(
      service.finalizeCoordinatedPayment(paymentId, userId),
    ).rejects.toThrow(ConflictException);
    expect(manager.save).not.toHaveBeenCalled();
  });

  it('abandonReservingPayment atomik olarak ABANDONED yapmalı ve release outbox oluşturmalı', async () => {
    queryBuilder.execute.mockResolvedValueOnce({ affected: 1 });
    const manager = {
      createQueryBuilder: jest.fn(() => queryBuilder),
      findOne: jest.fn().mockResolvedValueOnce(
        makePayment({ processingState: PaymentProcessingState.ABANDONED }),
      ),
      create: jest.fn((_e, d) => d),
      save: jest.fn(),
    };
    mockDataSource.transaction.mockImplementationOnce(async (cb) => cb(manager));

    await service.abandonReservingPayment(
      paymentId,
      userId,
      'lease-token-1',
      'Sipariş bulunamadı',
    );

    expect(queryBuilder.set).toHaveBeenCalledWith(
      expect.objectContaining({
        processingState: PaymentProcessingState.ABANDONED,
        recoveryLockedAt: null,
        recoveryLockedBy: null,
      }),
    );
    expect(manager.save).toHaveBeenCalledWith(
      OutboxEvent,
      expect.objectContaining({
        eventType: 'payment.reservation_release',
        aggregateId: paymentId,
      }),
    );
  });

  it('abandonReservingPayment bayat lease veya tamamlanmış ödemede ConflictException fırlatmalı', async () => {
    queryBuilder.execute.mockResolvedValueOnce({ affected: 0 });
    const manager = {
      createQueryBuilder: jest.fn(() => queryBuilder),
      save: jest.fn(),
    };
    mockDataSource.transaction.mockImplementationOnce(async (cb) => cb(manager));

    await expect(
      service.abandonReservingPayment(
        paymentId,
        userId,
        'stale-lease',
        'Sipariş bulunamadı',
      ),
    ).rejects.toThrow(ConflictException);
    expect(manager.save).not.toHaveBeenCalled();
  });

  it('coordinateReservation reserving -> reserved geçişini tamamlamalı', async () => {
    const reserving = makePayment({
      processingState: PaymentProcessingState.RESERVING,
      processingResult: PaymentProcessResult.SUCCESS,
    });
    const reserved = makePayment({
      processingState: PaymentProcessingState.RESERVED,
      processingResult: PaymentProcessResult.SUCCESS,
    });

    queryBuilder.execute.mockResolvedValue({ affected: 1 });
    repository.findOne
      .mockResolvedValueOnce(reserving)
      .mockResolvedValueOnce(reserved);
    httpService.post.mockReturnValue(
      of({
        data: {
          id: orderId,
          userId,
          status: 'confirmed',
          paymentReservationId: paymentId,
        },
        status: 200,
      }),
    );

    const result = await service.coordinateReservation(paymentId, userId, {
      result: PaymentProcessResult.SUCCESS,
    });

    expect(result.processingState).toBe(PaymentProcessingState.RESERVED);
  });

  it('finalizeCoordinatedPayment başarılı ödemede payment.succeeded outbox kaydı oluşturmalı', async () => {
    const reserved = makePayment({
      processingState: PaymentProcessingState.RESERVED,
      processingResult: PaymentProcessResult.SUCCESS,
    });
    const completed = makePayment({
      status: PaymentStatus.SUCCESS,
      processingState: PaymentProcessingState.COMPLETED,
    });

    const txQb = {
      update: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      execute: jest.fn().mockResolvedValue({ affected: 1 }),
    };
    const txManager = {
      findOne: jest.fn().mockResolvedValueOnce(reserved).mockResolvedValueOnce(completed),
      createQueryBuilder: jest.fn(() => txQb),
      create: jest.fn((_entity, data) => data),
      save: jest.fn(async (_entity, data) => data),
    };
    mockDataSource.transaction.mockImplementationOnce(async (cb) => cb(txManager));

    const result = await service.finalizeCoordinatedPayment(paymentId, userId);

    expect(result.status).toBe(PaymentStatus.SUCCESS);
    expect(txManager.save).toHaveBeenCalledTimes(1);
    expect(txManager.save).toHaveBeenCalledWith(
      OutboxEvent,
      expect.objectContaining({
        eventType: 'payment.succeeded',
        aggregateId: paymentId,
        payload: { paymentId, orderId, userId },
      }),
    );
  });

  it('finalizeCoordinatedPayment başarısız ödemede payment.failed ve payment.reservation_release oluşturmalı', async () => {
    const reserved = makePayment({
      processingState: PaymentProcessingState.RESERVED,
      processingResult: PaymentProcessResult.FAILED,
      processingFailureReason: 'Kart reddedildi',
    });
    const completed = makePayment({
      status: PaymentStatus.FAILED,
      failureReason: 'Kart reddedildi',
      processingState: PaymentProcessingState.COMPLETED,
    });

    const txQb = {
      update: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      execute: jest.fn().mockResolvedValue({ affected: 1 }),
    };
    const txManager = {
      findOne: jest.fn().mockResolvedValueOnce(reserved).mockResolvedValueOnce(completed),
      createQueryBuilder: jest.fn(() => txQb),
      create: jest.fn((_entity, data) => data),
      save: jest.fn(async (_entity, data) => data),
    };
    mockDataSource.transaction.mockImplementationOnce(async (cb) => cb(txManager));

    const result = await service.finalizeCoordinatedPayment(paymentId, userId);

    expect(result.status).toBe(PaymentStatus.FAILED);
    expect(txManager.save).toHaveBeenCalledTimes(2);
    expect(txManager.save).toHaveBeenCalledWith(
      OutboxEvent,
      expect.objectContaining({ eventType: 'payment.failed', aggregateId: paymentId }),
    );
    expect(txManager.save).toHaveBeenCalledWith(
      OutboxEvent,
      expect.objectContaining({
        eventType: 'payment.reservation_release',
        aggregateId: paymentId,
      }),
    );
  });
});
