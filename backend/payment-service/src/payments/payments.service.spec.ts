
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { HttpService } from '@nestjs/axios';
import { ConfigService } from '@nestjs/config';
import { PaymentProcessResult } from './dto/process-payment.dto';
import {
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
import { DataSource } from 'typeorm';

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
      ],
    }).compile();

    service = module.get<PaymentsService>(PaymentsService);

    configService.getOrThrow.mockReturnValue('http://localhost:3002');

    repository.create.mockReturnValue(payment);
    repository.save.mockResolvedValue(payment);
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
    ).rejects.toThrow(NotFoundException);

    expect(repository.save).not.toHaveBeenCalled();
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
    });

    it('başka kullanıcıya ait ödemeyi işlememeli', async () => {
      queryBuilder.execute.mockResolvedValue({ affected: 0 });
      manager.findOne.mockResolvedValue(null);

      await expect(
        service.process(paymentId, userId, {
          result: PaymentProcessResult.SUCCESS,
        }),
      ).rejects.toThrow(NotFoundException);
    });
  });
});
