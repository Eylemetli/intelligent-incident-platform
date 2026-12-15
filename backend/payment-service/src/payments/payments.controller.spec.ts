import { Reflector } from '@nestjs/core';
import { RolesGuard } from '../auth/guards/roles.guard';
import { ROLES_KEY } from '../auth/decorators/roles.decorator';
import { UserRole } from '../auth/enums/user-role.enum';
import { Test, TestingModule } from '@nestjs/testing';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CreatePaymentDto } from './dto/create-payment.dto';
import {
  PaymentProcessResult,
  ProcessPaymentDto,
} from './dto/process-payment.dto';
import { PaymentStatus } from './entities/payment.entity';
import type { AuthenticatedRequest } from '../auth/interfaces/authenticated-request.interface';

describe('PaymentsController', () => {
  let controller: PaymentsController;

  const mockPaymentsService = {
    create: jest.fn(),
    process: jest.fn(),
    findAll: jest.fn(),
    findOne: jest.fn(),
  };

  const userId = '550e8400-e29b-41d4-a716-446655440000';
  const orderId = '550e8400-e29b-41d4-a716-446655440001';
  const paymentId = '550e8400-e29b-41d4-a716-446655440002';

  const makeRequest = (role = 'developer', token = 'jwt-token') =>
    ({
      headers: {
        authorization: `Bearer ${token}`,
      },
      user: {
        sub: userId,
        email: 'user@example.com',
        role,
      },
    }) as unknown as AuthenticatedRequest;

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [PaymentsController],
      providers: [
        {
          provide: PaymentsService,
          useValue: mockPaymentsService,
        },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: jest.fn().mockReturnValue(true),
      })
      .overrideGuard(RolesGuard)
      .useValue({
        canActivate: jest.fn().mockReturnValue(true),
      })
      .compile();

    controller = module.get<PaymentsController>(PaymentsController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('create isteğinde Bearer token ve kullanıcı bilgisini PaymentsService.create metoduna iletmeli', async () => {
    const dto: CreatePaymentDto = {
      orderId,
      amount: 250,
      currency: 'TRY',
    };
    const created = { id: paymentId, status: PaymentStatus.PENDING };
    mockPaymentsService.create.mockResolvedValue(created);

    const result = await controller.create(
      dto,
      makeRequest('developer', 'abc.def.ghi'),
    );

    expect(mockPaymentsService.create).toHaveBeenCalledWith(
      dto,
      userId,
      'abc.def.ghi',
    );
    expect(result).toEqual(created);
  });

  it.each(['admin', 'manager'])(
    '%s rolü ile process isteğini PaymentsService.process metoduna iletmeli',
    async (role) => {
      const dto: ProcessPaymentDto = {
        result: PaymentProcessResult.SUCCESS,
      };
      const processed = { id: paymentId, status: PaymentStatus.SUCCESS };
      mockPaymentsService.process.mockResolvedValue(processed);

      const result = await controller.process(
        paymentId,
        dto,
        makeRequest(role),
      );

      expect(mockPaymentsService.process).toHaveBeenCalledWith(
        paymentId,
        userId,
        dto,
      );
      expect(result).toEqual(processed);
    },
  );

  it('process endpointi yalnızca admin ve manager rollerine izin vermeli', () => {
    const reflector = new Reflector();

    const roles = reflector.get<UserRole[]>(
      ROLES_KEY,
      PaymentsController.prototype.process,
    );

    expect(roles).toEqual([
      UserRole.ADMIN,
      UserRole.MANAGER,
    ]);

    expect(roles).not.toContain(UserRole.DEVELOPER);
  });

  it('create endpointinde ek rol kısıtlaması bulunmamalı', () => {
    const reflector = new Reflector();

    const roles = reflector.getAllAndOverride<UserRole[]>(
      ROLES_KEY,
      [
        PaymentsController.prototype.create,
        PaymentsController,
      ],
    );

    expect(roles).toBeUndefined();
  });

  describe('DTO validations', () => {
    it('geçerli CreatePaymentDto kabul etmeli, geçersiz veriyi reddetmeli', async () => {
      const valid = plainToInstance(CreatePaymentDto, {
        orderId,
        amount: 120.5,
        currency: 'TRY',
      });
      expect(await validate(valid)).toHaveLength(0);

      const invalid = plainToInstance(CreatePaymentDto, {
        orderId: 'not-a-uuid',
        amount: -5.123,
        currency: 'TRYY',
      });
      const errors = await validate(invalid);
      expect(errors.map((e) => e.property)).toEqual(
        expect.arrayContaining(['orderId', 'amount', 'currency']),
      );
    });

    it('ProcessPaymentDto FAILED durumunda failureReason zorunlu olmalı, SUCCESS durumunda opsiyonel olmalı', async () => {
      const validSuccess = plainToInstance(ProcessPaymentDto, {
        result: PaymentProcessResult.SUCCESS,
      });
      expect(await validate(validSuccess)).toHaveLength(0);

      const invalidFailed = plainToInstance(ProcessPaymentDto, {
        result: PaymentProcessResult.FAILED,
        failureReason: '',
      });
      const errors = await validate(invalidFailed);
      expect(errors.map((e) => e.property)).toContain('failureReason');

      const validFailed = plainToInstance(ProcessPaymentDto, {
        result: PaymentProcessResult.FAILED,
        failureReason: 'Kart limiti yetersiz',
      });
      expect(await validate(validFailed)).toHaveLength(0);
    });
  });

  it('findAll isteğini authenticated userId ile PaymentsService.findAll metoduna iletmeli', async () => {
    const payments = [{ id: paymentId, userId }];
    mockPaymentsService.findAll = jest.fn().mockResolvedValue(payments);

    const result = await controller.findAll(makeRequest('developer'));

    expect(mockPaymentsService.findAll).toHaveBeenCalledWith(userId);
    expect(result).toEqual(payments);
  });

  it('findOne isteğini id ve authenticated userId ile PaymentsService.findOne metoduna iletmeli', async () => {
    const payment = { id: paymentId, userId };
    mockPaymentsService.findOne = jest.fn().mockResolvedValue(payment);

    const result = await controller.findOne(paymentId, makeRequest('admin'));

    expect(mockPaymentsService.findOne).toHaveBeenCalledWith(paymentId, userId);
    expect(result).toEqual(payment);
  });
});
