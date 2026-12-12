import 'reflect-metadata';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { Reflector } from '@nestjs/core';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';
import { CreateOrderDto } from './dto/create-order.dto';
import { OrderStatus } from './entities/order.entity';
import { ROLES_KEY } from '../auth/decorators/roles.decorator';
import type { AuthenticatedRequest } from '../auth/interfaces/authenticated-request.interface';
import { UserRole } from '../auth/enums/user-role.enum';

describe('OrdersController', () => {
  let controller: OrdersController;

  const ordersService = {
    create: jest.fn(),
    findAll: jest.fn(),
    findOne: jest.fn(),
    cancel: jest.fn(),
    confirm: jest.fn(),
  };

  const userId = '550e8400-e29b-41d4-a716-446655440000';
  const orderId = '550e8400-e29b-41d4-a716-446655440001';

  const makeRequest = (role = 'developer') =>
    ({
      user: {
        sub: userId,
        email: 'user@example.com',
        role,
      },
    }) as AuthenticatedRequest;

  beforeEach(async () => {
    jest.resetAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [OrdersController],
      providers: [
        {
          provide: OrdersService,
          useValue: ordersService,
        },
        {
          provide: JwtService,
          useValue: { verifyAsync: jest.fn() },
        },
        Reflector,
      ],
    }).compile();

    controller = module.get<OrdersController>(OrdersController);
  });

  it('create isteğini OrdersService.create metoduna iletmeli', async () => {
    const dto: CreateOrderDto = { totalAmount: 199.9, currency: 'TRY' };
    const created = { id: orderId, status: OrderStatus.PENDING };
    ordersService.create.mockResolvedValue(created);

    const result = await controller.create(dto, makeRequest());

    expect(ordersService.create).toHaveBeenCalledWith(dto, userId);
    expect(result).toEqual(created);
  });

  it('findAll isteğini OrdersService.findAll metoduna iletmeli', async () => {
    const orders = [{ id: orderId }];
    ordersService.findAll.mockResolvedValue(orders);

    const result = await controller.findAll(makeRequest());

    expect(ordersService.findAll).toHaveBeenCalledWith(userId);
    expect(result).toEqual(orders);
  });

  it('findOne isteğini OrdersService.findOne metoduna iletmeli', async () => {
    const order = { id: orderId };
    ordersService.findOne.mockResolvedValue(order);

    const result = await controller.findOne(orderId, makeRequest());

    expect(ordersService.findOne).toHaveBeenCalledWith(orderId, userId);
    expect(result).toEqual(order);
  });

  it('cancel isteğini OrdersService.cancel metoduna iletmeli', async () => {
    const cancelled = { id: orderId, status: OrderStatus.CANCELLED };
    ordersService.cancel.mockResolvedValue(cancelled);

    const result = await controller.cancel(orderId, makeRequest());

    expect(ordersService.cancel).toHaveBeenCalledWith(orderId, userId);
    expect(result).toEqual(cancelled);
  });

  it('confirm isteğini OrdersService.confirm metoduna iletmeli ve admin/manager rol metadata taşımalı', async () => {
    const confirmed = { id: orderId, status: OrderStatus.CONFIRMED };
    ordersService.confirm.mockResolvedValue(confirmed);

    const result = await controller.confirm(orderId, makeRequest('admin'));

    expect(ordersService.confirm).toHaveBeenCalledWith(orderId, userId);
    expect(result).toEqual(confirmed);
    expect(
      Reflect.getMetadata(ROLES_KEY, OrdersController.prototype.confirm),
    ).toEqual([UserRole.ADMIN, UserRole.MANAGER]);
  });

  it.each([
    'create',
    'findAll',
    'findOne',
    'cancel',
  ] as const)(
    '%s endpointinde ek rol kısıtlaması bulunmamalı',
    (method) => {
      const reflector = new Reflector();

      const roles = reflector.getAllAndOverride<UserRole[]>(
        ROLES_KEY,
        [
          OrdersController.prototype[method],
          OrdersController,
        ],
      );

      expect(roles).toBeUndefined();
    },
  );

  describe('CreateOrderDto validation', () => {
    it('geçerli sipariş DTO verisini kabul etmeli', async () => {
      const dto = plainToInstance(CreateOrderDto, {
        totalAmount: 125.5,
        currency: 'USD',
      });

      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    });

    it('negatif tutar, 2 haneden fazla ondalık ve hatalı para birimini reddetmeli', async () => {
      const dto = plainToInstance(CreateOrderDto, {
        totalAmount: -10.123,
        currency: 'TR',
      });

      const errors = await validate(dto);
      const fields = errors.map((e) => e.property);

      expect(fields).toEqual(
        expect.arrayContaining(['totalAmount', 'currency']),
      );
    });

    it('maksimum sınırı aşan tutarı reddetmeli', async () => {
      const dto = plainToInstance(CreateOrderDto, {
        totalAmount: 10000000000,
      });

      const errors = await validate(dto);
      expect(errors.map((e) => e.property)).toContain('totalAmount');
    });
  });
});
