
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { OrdersService } from './orders.service';
import { Order, OrderStatus } from './entities/order.entity';

describe('OrdersService', () => {
    let service: OrdersService;

    const queryBuilder = {
        update: jest.fn().mockReturnThis(),
        set: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        returning: jest.fn().mockReturnThis(),
        execute: jest.fn(),
    };

    const repository = {
        create: jest.fn((entity) => entity),
        save: jest.fn(),
        find: jest.fn(),
        findOne: jest.fn(),
        createQueryBuilder: jest.fn(() => queryBuilder),
    };

    const userId = '550e8400-e29b-41d4-a716-446655440000';
    const orderId = '550e8400-e29b-41d4-a716-446655440001';

    const makeOrder = (
        overrides: Partial<Order> = {},
    ): Order =>
        ({
            id: orderId,
            userId,
            orderNumber: 'ORD-TEST',
            totalAmount: '250.00',
            currency: 'TRY',
            status: OrderStatus.PENDING,
            createdAt: new Date(),
            updatedAt: new Date(),
            ...overrides,
        }) as Order;

    const mockDataSource = {
        transaction: jest.fn(),
    };

    beforeEach(async () => {
        jest.resetAllMocks();
        repository.create.mockImplementation((entity) => entity);
        repository.createQueryBuilder.mockReturnValue(queryBuilder);
        queryBuilder.update.mockReturnThis();
        queryBuilder.set.mockReturnThis();
        queryBuilder.where.mockReturnThis();
        queryBuilder.returning.mockReturnThis();
        queryBuilder.execute.mockResolvedValue({ affected: 0, raw: [] });

        const module: TestingModule =
            await Test.createTestingModule({
                providers: [
                    OrdersService,
                    {
                        provide: getRepositoryToken(Order),
                        useValue: repository,
                    },
                    {
                        provide: DataSource,
                        useValue: mockDataSource,
                    },
                ],
            }).compile();

        service = module.get<OrdersService>(OrdersService);
    });

    describe('create', () => {
        it('sipariş oluşturmalı', async () => {
            const dto = {
                totalAmount: 250,
                currency: 'TRY',
            };

            const order = makeOrder();

            repository.create.mockReturnValue(order);
            repository.save.mockResolvedValue(order);

            const result = await service.create(dto, userId);

            expect(repository.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    userId,
                    totalAmount: '250.00',
                    currency: 'TRY',
                    status: OrderStatus.PENDING,
                    orderNumber: expect.stringMatching(/^ORD-/),
                }),
            );

            expect(repository.save).toHaveBeenCalledWith(order);
            expect(result).toEqual(order);
        });

        it('currency verilmezse TRY varsayılanı ve küçük harfi büyük harfe çevirmeli', async () => {
            const order = makeOrder({ currency: 'USD', totalAmount: '99.50' });
            repository.create.mockReturnValue(order);
            repository.save.mockResolvedValue(order);

            await service.create({ totalAmount: 99.5, currency: 'usd' }, userId);

            expect(repository.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    totalAmount: '99.50',
                    currency: 'USD',
                }),
            );

            await service.create({ totalAmount: 50 }, userId);

            expect(repository.create).toHaveBeenLastCalledWith(
                expect.objectContaining({
                    totalAmount: '50.00',
                    currency: 'TRY',
                }),
            );
        });

        it('repository save hatasını iletmeli', async () => {
            const dbError = new Error('DB write error');
            repository.create.mockReturnValue(makeOrder());
            repository.save.mockRejectedValue(dbError);

            await expect(
                service.create({ totalAmount: 100 }, userId),
            ).rejects.toBe(dbError);
        });
    });

    describe('findAll', () => {
        it('yalnızca kullanıcının siparişlerini getirmeli', async () => {
            const orders = [makeOrder()];

            repository.find.mockResolvedValue(orders);

            const result = await service.findAll(userId);

            expect(repository.find).toHaveBeenCalledWith({
                where: { userId },
                order: { createdAt: 'DESC' },
            });

            expect(result).toEqual(orders);
        });

        it('sipariş yoksa boş dizi döndürmeli', async () => {
            repository.find.mockResolvedValue([]);

            await expect(service.findAll(userId)).resolves.toEqual([]);
        });
    });

    describe('findOne', () => {
        it('kullanıcının siparişini getirmeli', async () => {
            const order = makeOrder();

            repository.findOne.mockResolvedValue(order);

            const result = await service.findOne(orderId, userId);

            expect(repository.findOne).toHaveBeenCalledWith({
                where: { id: orderId, userId },
            });

            expect(result).toEqual(order);
        });

        it('sipariş bulunamazsa 404 fırlatmalı', async () => {
            repository.findOne.mockResolvedValue(null);

            await expect(
                service.findOne(orderId, userId),
            ).rejects.toThrow(NotFoundException);
        });
    });

    describe('cancel', () => {
        it('pending siparişi iptal etmeli', async () => {
            const updated = makeOrder({ status: OrderStatus.CANCELLED });
            queryBuilder.execute.mockResolvedValue({
                affected: 1,
                raw: [updated],
            });

            const result = await service.cancel(orderId, userId);

            expect(result.status).toBe(OrderStatus.CANCELLED);
            expect(queryBuilder.where).toHaveBeenCalledWith(
                'id = :id AND userId = :userId AND status IN (:...allowedStatuses) AND paymentReservationId IS NULL',
                {
                    id: orderId,
                    userId,
                    allowedStatuses: [OrderStatus.PENDING, OrderStatus.CONFIRMED],
                },
            );
            expect(repository.save).not.toHaveBeenCalled();
        });

        it('confirmed siparişi iptal etmeli', async () => {
            const updated = makeOrder({ status: OrderStatus.CANCELLED });
            queryBuilder.execute.mockResolvedValue({
                affected: 1,
                raw: [updated],
            });

            const result = await service.cancel(orderId, userId);

            expect(result.status).toBe(OrderStatus.CANCELLED);
            expect(repository.save).not.toHaveBeenCalled();
        });

        it('iptal edilecek sipariş bulunamazsa 404 fırlatmalı', async () => {
            queryBuilder.execute.mockResolvedValue({ affected: 0, raw: [] });
            repository.findOne.mockResolvedValue(null);

            await expect(
                service.cancel(orderId, userId),
            ).rejects.toThrow(NotFoundException);

            expect(repository.save).not.toHaveBeenCalled();
        });

        it('zaten cancelled siparişi tekrar iptal etmemeli', async () => {
            queryBuilder.execute.mockResolvedValue({ affected: 0, raw: [] });
            const order = makeOrder({ status: OrderStatus.CANCELLED });
            repository.findOne.mockResolvedValue(order);

            await expect(
                service.cancel(orderId, userId),
            ).rejects.toThrow(ConflictException);

            expect(repository.save).not.toHaveBeenCalled();
        });

        it('paid siparişi iptal etmemeli', async () => {
            queryBuilder.execute.mockResolvedValue({ affected: 0, raw: [] });
            const order = makeOrder({
                status: OrderStatus.PAID,
            });

            repository.findOne.mockResolvedValue(order);

            await expect(
                service.cancel(orderId, userId),
            ).rejects.toThrow(ConflictException);

            expect(repository.save).not.toHaveBeenCalled();
        });
    });

    describe('confirm', () => {
        it('pending siparişi onaylamalı', async () => {
            const updated = makeOrder({ status: OrderStatus.CONFIRMED });
            queryBuilder.execute.mockResolvedValue({
                affected: 1,
                raw: [updated],
            });

            const result = await service.confirm(orderId, userId);

            expect(result.status).toBe(OrderStatus.CONFIRMED);
            expect(queryBuilder.where).toHaveBeenCalledWith(
                'id = :id AND userId = :userId AND status = :expectedStatus',
                {
                    id: orderId,
                    userId,
                    expectedStatus: OrderStatus.PENDING,
                },
            );
            expect(repository.save).not.toHaveBeenCalled();
        });

        it('confirmed veya paid siparişi tekrar onaylamamalı', async () => {
            queryBuilder.execute.mockResolvedValue({ affected: 0, raw: [] });
            for (const status of [OrderStatus.CONFIRMED, OrderStatus.PAID]) {
                repository.findOne.mockResolvedValue(makeOrder({ status }));

                await expect(
                    service.confirm(orderId, userId),
                ).rejects.toThrow(ConflictException);
            }

            expect(repository.save).not.toHaveBeenCalled();
        });

        it('cancelled siparişi onaylamamalı', async () => {
            queryBuilder.execute.mockResolvedValue({ affected: 0, raw: [] });
            const order = makeOrder({
                status: OrderStatus.CANCELLED,
            });

            repository.findOne.mockResolvedValue(order);

            await expect(
                service.confirm(orderId, userId),
            ).rejects.toThrow(ConflictException);

            expect(repository.save).not.toHaveBeenCalled();
        });

        it('başkasının siparişini onaylamamalı', async () => {
            queryBuilder.execute.mockResolvedValue({ affected: 0, raw: [] });
            repository.findOne.mockResolvedValue(null);

            await expect(
                service.confirm(orderId, userId),
            ).rejects.toThrow(NotFoundException);
        });
    });

    describe('Ownership Security', () => {
        const otherUserId =
            '550e8400-e29b-41d4-a716-446655440099';

        it.each([
            'findOne',
            'cancel',
            'confirm',
        ] as const)(
            '%s başka kullanıcıya ait siparişe erişimi engellemeli',
            async (method) => {
                const order = makeOrder();

                // Repository gerçek sahiplik sorgusunu taklit eder.
                repository.findOne.mockImplementation(
                    async ({ where }) => {
                        if (
                            where.id === order.id &&
                            where.userId === order.userId
                        ) {
                            return order;
                        }

                        return null;
                    },
                );

                await expect(
                    service[method](orderId, otherUserId),
                ).rejects.toThrow(NotFoundException);

                // Sorguda hem sipariş hem kullanıcı ID'si bulunmalı.
                expect(repository.findOne).toHaveBeenCalledWith({
                    where: {
                        id: orderId,
                        userId: otherUserId,
                    },
                });

                // Yetkisiz işlem herhangi bir kayıt değiştirmemeli.
                expect(repository.save).not.toHaveBeenCalled();

                expect(order.status).toBe(OrderStatus.PENDING);
            },
        );

        it('body içindeki userId yerine doğrulanmış kullanıcı ID bilgisini kullanmalı', async () => {
            const dto = {
                totalAmount: 250,
                currency: 'TRY',
                userId: otherUserId,
            };

            const order = makeOrder();

            repository.create.mockReturnValue(order);
            repository.save.mockResolvedValue(order);

            await service.create(dto, userId);

            expect(repository.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    userId,
                }),
            );

            expect(repository.create).not.toHaveBeenCalledWith(
                expect.objectContaining({
                    userId: otherUserId,
                }),
            );
        });
    });
});
