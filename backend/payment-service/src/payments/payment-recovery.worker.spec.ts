import {
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import {
  Payment,
  PaymentProcessingState,
  PaymentStatus,
} from './entities/payment.entity';
import {
  PaymentCoordinationService,
  RemoteReservationRejectedException,
} from './payment-coordination.service';
import { PaymentRecoveryWorker } from './payment-recovery.worker';

describe('PaymentRecoveryWorker', () => {
  let worker: PaymentRecoveryWorker;

  const updateQb = {
    update: jest.fn().mockReturnThis(),
    set: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    whereInIds: jest.fn().mockReturnThis(),
    execute: jest.fn().mockResolvedValue({ affected: 1 }),
  };

  const selectQb = {
    setLock: jest.fn().mockReturnThis(),
    setOnLocked: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    take: jest.fn().mockReturnThis(),
    getMany: jest.fn(),
  };

  const paymentRepository = {
    update: jest.fn().mockResolvedValue({ affected: 1 }),
    createQueryBuilder: jest.fn(() => updateQb),
  };

  const coordinationService = {
    reserveOrderForPayment: jest.fn(),
    markReservationAcquired: jest.fn(),
    finalizeCoordinatedPayment: jest.fn(),
    abandonReservingPayment: jest.fn(),
  };

  const txManager = {
    createQueryBuilder: jest.fn((entity?: unknown) =>
      entity ? selectQb : updateQb,
    ),
  };

  const dataSource = {
    transaction: jest.fn(async (cb: (m: typeof txManager) => Promise<unknown>) =>
      cb(txManager),
    ),
  };

  function makePayment(overrides: Partial<Payment> = {}): Payment {
    return {
      id: '11111111-1111-4111-8111-111111111111',
      orderId: '22222222-2222-4222-8222-222222222222',
      userId: '33333333-3333-4333-8333-333333333333',
      amount: '100.00',
      currency: 'TRY',
      status: PaymentStatus.PENDING,
      failureReason: null,
      processingState: PaymentProcessingState.RESERVING,
      processingResult: 'success',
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
    selectQb.getMany.mockResolvedValue([]);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PaymentRecoveryWorker,
        { provide: getRepositoryToken(Payment), useValue: paymentRepository },
        { provide: PaymentCoordinationService, useValue: coordinationService },
        { provide: DataSource, useValue: dataSource },
      ],
    }).compile();

    worker = module.get<PaymentRecoveryWorker>(PaymentRecoveryWorker);
  });

  it('reserving durumundaki ödemeyi rezerve edip sonuçlandırmalı', async () => {
    const payment = makePayment({
      processingState: PaymentProcessingState.RESERVING,
    });
    selectQb.getMany.mockResolvedValueOnce([payment]);

    await worker.recoverIncompletePayments();

    expect(coordinationService.reserveOrderForPayment).toHaveBeenCalledWith(
      payment,
    );
    expect(coordinationService.markReservationAcquired).toHaveBeenCalledWith(
      payment.id,
      payment.userId,
      expect.any(String),
    );
    expect(coordinationService.finalizeCoordinatedPayment).toHaveBeenCalledWith(
      payment.id,
      payment.userId,
      expect.any(String),
    );
  });

  it('reserved durumundaki ödemeyi doğrudan sonuçlandırmalı', async () => {
    const payment = makePayment({
      processingState: PaymentProcessingState.RESERVED,
    });
    selectQb.getMany.mockResolvedValueOnce([payment]);

    await worker.recoverIncompletePayments();

    expect(coordinationService.reserveOrderForPayment).not.toHaveBeenCalled();
    expect(coordinationService.finalizeCoordinatedPayment).toHaveBeenCalledWith(
      payment.id,
      payment.userId,
      expect.any(String),
    );
  });

  it('geçici 503 hatasında üstel geri çekilme ile retry planlamalı', async () => {
    const payment = makePayment({
      processingState: PaymentProcessingState.RESERVING,
      recoveryAttempts: 1,
    });
    selectQb.getMany.mockResolvedValueOnce([payment]);
    coordinationService.reserveOrderForPayment.mockRejectedValueOnce(
      new ServiceUnavailableException('Order Service kapalı'),
    );

    await worker.recoverIncompletePayments();

    expect(updateQb.set).toHaveBeenCalledWith(
      expect.objectContaining({
        recoveryAttempts: 2,
        recoveryLockedAt: null,
        recoveryLockedBy: null,
        recoveryNextAttemptAt: expect.any(Date),
      }),
    );
    expect(updateQb.andWhere).toHaveBeenCalledWith(
      'recovery_locked_by = :claimToken',
      { claimToken: expect.any(String) },
    );
  });

  it('reserving sırasında RemoteReservationRejectedException alındığında atomik terk çağırmalı', async () => {
    const payment = makePayment({
      processingState: PaymentProcessingState.RESERVING,
    });
    selectQb.getMany.mockResolvedValueOnce([payment]);
    coordinationService.reserveOrderForPayment.mockRejectedValueOnce(
      new RemoteReservationRejectedException('Sipariş bulunamadı'),
    );

    await worker.recoverIncompletePayments();

    expect(coordinationService.abandonReservingPayment).toHaveBeenCalledWith(
      payment.id,
      payment.userId,
      expect.any(String),
      'Sipariş bulunamadı',
    );
  });

  it('yerel ConflictException veya NotFoundException terk (abandon) tetiklememeli, retry planlamalı', async () => {
    const payment = makePayment({
      processingState: PaymentProcessingState.RESERVING,
    });
    selectQb.getMany.mockResolvedValueOnce([payment]);
    coordinationService.markReservationAcquired.mockRejectedValueOnce(
      new ConflictException('Yerel koordinasyon çakışması'),
    );

    await worker.recoverIncompletePayments();

    expect(coordinationService.abandonReservingPayment).not.toHaveBeenCalled();
    expect(updateQb.set).toHaveBeenCalledWith(
      expect.objectContaining({
        recoveryAttempts: 1,
        recoveryLockedAt: null,
        recoveryLockedBy: null,
      }),
    );
  });

  it('lease yenilemesi başarısız olursa (bayat worker) markReservationAcquired çağrılmamalı', async () => {
    const payment = makePayment({
      processingState: PaymentProcessingState.RESERVING,
    });
    selectQb.getMany.mockResolvedValueOnce([payment]);
    updateQb.execute
      .mockResolvedValueOnce({ affected: 1 }) // claimBatch
      .mockResolvedValueOnce({ affected: 0 }); // renewLease

    await worker.recoverIncompletePayments();

    expect(coordinationService.reserveOrderForPayment).toHaveBeenCalledTimes(1);
    expect(coordinationService.markReservationAcquired).not.toHaveBeenCalled();
    expect(coordinationService.finalizeCoordinatedPayment).not.toHaveBeenCalled();
  });

  it('bir ödemedeki hata batch içindeki diğer ödemelerin kurtarılmasını engellememeli', async () => {
    const p1 = makePayment({ id: '11111111-1111-4111-8111-111111111111' });
    const p2 = makePayment({
      id: '11111111-1111-4111-8111-111111111112',
      processingState: PaymentProcessingState.RESERVED,
    });
    selectQb.getMany.mockResolvedValueOnce([p1, p2]);
    coordinationService.reserveOrderForPayment.mockRejectedValueOnce(
      new ServiceUnavailableException('Geçici hata'),
    );

    await worker.recoverIncompletePayments();

    expect(coordinationService.finalizeCoordinatedPayment).toHaveBeenCalledWith(
      p2.id,
      p2.userId,
      expect.any(String),
    );
  });
});
