import { Test, TestingModule } from '@nestjs/testing';
import { InternalOrdersController } from './internal-orders.controller';
import { OrdersService } from './orders.service';
import { InternalServiceGuard } from '../auth/guards/internal-service.guard';

describe('InternalOrdersController', () => {
  let controller: InternalOrdersController;

  const mockOrdersService = {
    reservePayment: jest.fn(),
    markPaid: jest.fn(),
    releasePayment: jest.fn(),
  };

  const orderId = '11111111-1111-4111-8111-111111111111';
  const paymentId = '22222222-2222-4222-8222-222222222222';
  const userId = '33333333-3333-4333-8333-333333333333';

  beforeEach(async () => {
    jest.resetAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [InternalOrdersController],
      providers: [
        { provide: OrdersService, useValue: mockOrdersService },
      ],
    })
      .overrideGuard(InternalServiceGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<InternalOrdersController>(InternalOrdersController);
  });

  it('reservePayment çağrısını OrdersService.reservePayment metoduna iletmeli', async () => {
    const order = { id: orderId, paymentReservationId: paymentId };
    mockOrdersService.reservePayment.mockResolvedValue(order);

    const result = await controller.reservePayment(orderId, {
      paymentId,
      userId,
    });

    expect(mockOrdersService.reservePayment).toHaveBeenCalledWith(
      orderId,
      paymentId,
      userId,
    );
    expect(result).toEqual(order);
  });

  it('markPaid çağrısını OrdersService.markPaid metoduna iletmeli', async () => {
    const order = { id: orderId, status: 'paid' };
    mockOrdersService.markPaid.mockResolvedValue(order);

    const result = await controller.markPaid(orderId, {
      paymentId,
      userId,
    });

    expect(mockOrdersService.markPaid).toHaveBeenCalledWith(
      orderId,
      paymentId,
      userId,
    );
    expect(result).toEqual(order);
  });

  it('releasePayment çağrısını OrdersService.releasePayment metoduna iletmeli', async () => {
    const order = { id: orderId, paymentReservationId: null };
    mockOrdersService.releasePayment.mockResolvedValue(order);

    const result = await controller.releasePayment(orderId, {
      paymentId,
      userId,
    });

    expect(mockOrdersService.releasePayment).toHaveBeenCalledWith(
      orderId,
      paymentId,
      userId,
    );
    expect(result).toEqual(order);
  });
});
