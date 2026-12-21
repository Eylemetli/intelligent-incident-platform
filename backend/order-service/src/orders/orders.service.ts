
import { Injectable, NotFoundException, ConflictException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, QueryFailedError, Repository } from 'typeorm';
import { randomUUID } from 'crypto';
import { Order, OrderStatus } from './entities/order.entity';
import {
    OrderPaymentReservation,
    OrderPaymentReservationState,
} from './entities/order-payment-reservation.entity';
import { CreateOrderDto } from './dto/create-order.dto';

@Injectable()
export class OrdersService {
    constructor(
        //TypeORM üzerinden orders tablosuna erişiyoruz.
        @InjectRepository(Order)
        private readonly orderRepository: Repository<Order>,
        private readonly dataSource: DataSource,
    ) { }

    async create(dto: CreateOrderDto, userId: string): Promise<Order> {
        //Kaydedilecek Order nesnesini hazırlıyoruz.
        const order = this.orderRepository.create({
            userId: userId,
            orderNumber: `ORD-${randomUUID()}`,//Benzersiz sipariş numarası oluşturuyoruz.
            totalAmount: dto.totalAmount.toFixed(2),
            currency: dto.currency?.toUpperCase() ?? 'TRY',
            status: OrderStatus.PENDING,//Siparişin başlangıç durumunu belirliyoruz.
        });
        //save ile Siparişi PostgreSQL'e kaydediyoruz.
        return this.orderRepository.save(order);
    }


    async findAll(userId: string): Promise<Order[]> {
        return this.orderRepository.find({
            where: { userId },
            order: {
                createdAt: 'DESC',
            },
        });
    }

    async findOne(id: string, userId: string): Promise<Order> {
        const order = await this.orderRepository.findOne({
            where: {
                id,
                userId,
            },
        });

        if (!order) {
            throw new NotFoundException('Sipariş bulunamadı');
        }

        return order;
    }

    private mapRawOrder(row: Record<string, unknown>): Order {
        return this.orderRepository.create({
            id: row.id as string,
            userId: (row.user_id ?? row.userId) as string,
            orderNumber: (row.order_number ?? row.orderNumber) as string,
            totalAmount: String(row.total_amount ?? row.totalAmount),
            currency: row.currency as string,
            status: row.status as OrderStatus,
            createdAt: new Date((row.created_at ?? row.createdAt) as string | Date),
            updatedAt: new Date((row.updated_at ?? row.updatedAt) as string | Date),
        });
    }

    async cancel(id: string, userId: string): Promise<Order> {
        const result = await this.orderRepository
            .createQueryBuilder()
            .update(Order)
            .set({ status: OrderStatus.CANCELLED })
            .where(
                'id = :id AND userId = :userId AND status IN (:...allowedStatuses) AND paymentReservationId IS NULL',
                {
                    id,
                    userId,
                    allowedStatuses: [OrderStatus.PENDING, OrderStatus.CONFIRMED],
                },
            )
            .returning('*')
            .execute();

        if (!result.affected || !result.raw?.length) {
            const existing = await this.orderRepository.findOne({
                where: { id, userId },
            });
            if (!existing) {
                throw new NotFoundException('Sipariş bulunamadı');
            }
            throw new ConflictException(
                'Bu durumdaki sipariş iptal edilemez',
            );
        }

        return this.mapRawOrder(result.raw[0] as Record<string, unknown>);
    }

    //Koşullu atomik UPDATE ile yalnızca kullanıcıya ait pending sipariş onaylanır.
    async confirm(id: string, userId: string): Promise<Order> {
        const result = await this.orderRepository
            .createQueryBuilder()
            .update(Order)
            .set({ status: OrderStatus.CONFIRMED })
            .where('id = :id AND userId = :userId AND status = :expectedStatus', {
                id,
                userId,
                expectedStatus: OrderStatus.PENDING,
            })
            .returning('*')
            .execute();

        if (!result.affected || !result.raw?.length) {
            const existing = await this.orderRepository.findOne({
                where: { id, userId },
            });
            if (!existing) {
                throw new NotFoundException('Sipariş bulunamadı');
            }
            throw new ConflictException(
                'Yalnızca bekleyen siparişler onaylanabilir',
            );
        }

        return this.mapRawOrder(result.raw[0] as Record<string, unknown>);
    }

    async reservePayment(
        orderId: string,
        paymentId: string,
        userId: string,
    ): Promise<Order> {
        try {
            return await this.dataSource.transaction(async (manager) => {
                const order = await manager.findOne(Order, {
                    where: { id: orderId, userId },
                    lock: { mode: 'pessimistic_write' },
                });

                if (!order) {
                    throw new NotFoundException('Sipariş bulunamadı');
                }

                const existingReservation = await manager.findOne(
                    OrderPaymentReservation,
                    {
                        where: { paymentId },
                        lock: { mode: 'pessimistic_write' },
                    },
                );

                if (existingReservation) {
                    if (
                        existingReservation.orderId !== orderId ||
                        existingReservation.userId !== userId
                    ) {
                        throw new ConflictException(
                            'Ödeme rezervasyonu başka bir siparişle eşleşiyor',
                        );
                    }
                    if (
                        existingReservation.state === OrderPaymentReservationState.RELEASED ||
                        existingReservation.state === OrderPaymentReservationState.PAID
                    ) {
                        throw new ConflictException(
                            'Sonlanmış ödeme rezervasyonu yeniden açılamaz',
                        );
                    }
                    if (
                        order.status !== OrderStatus.CONFIRMED ||
                        order.paymentReservationId !== paymentId
                    ) {
                        throw new ConflictException(
                            'Sipariş ve rezervasyon durumu tutarsız',
                        );
                    }
                    return order;
                }

                if (order.status !== OrderStatus.CONFIRMED) {
                    throw new ConflictException(
                        'Yalnızca onaylanmış siparişler için ödeme rezervasyonu alınabilir',
                    );
                }

                if (
                    order.paymentReservationId !== null &&
                    order.paymentReservationId !== paymentId
                ) {
                    throw new ConflictException(
                        'Sipariş için zaten aktif bir ödeme rezervasyonu mevcut',
                    );
                }

                await manager.insert(OrderPaymentReservation, {
                    paymentId,
                    orderId,
                    userId,
                    state: OrderPaymentReservationState.RESERVED,
                });

                order.paymentReservationId = paymentId;
                return manager.save(Order, order);
            });
        } catch (error: unknown) {
            if (
                error instanceof QueryFailedError &&
                (error.driverError as { code?: string })?.code === '23505'
            ) {
                throw new ConflictException('Ödeme rezervasyonu çakışması oluştu');
            }
            throw error;
        }
    }

    async markPaid(
        orderId: string,
        paymentId: string,
        userId: string,
    ): Promise<Order> {
        return this.dataSource.transaction(async (manager) => {
            const order = await manager.findOne(Order, {
                where: { id: orderId, userId },
                lock: { mode: 'pessimistic_write' },
            });

            if (!order) {
                throw new NotFoundException('Sipariş bulunamadı');
            }

            const reservation = await manager.findOne(OrderPaymentReservation, {
                where: { paymentId },
                lock: { mode: 'pessimistic_write' },
            });

            if (
                !reservation ||
                reservation.orderId !== orderId ||
                reservation.userId !== userId
            ) {
                throw new ConflictException(
                    'Geçerli ödeme rezervasyonu bulunamadı',
                );
            }

            if (
                reservation.state === OrderPaymentReservationState.PAID &&
                order.status === OrderStatus.PAID &&
                order.paymentReservationId === paymentId
            ) {
                return order;
            }

            if (
                reservation.state !== OrderPaymentReservationState.RESERVED ||
                order.status !== OrderStatus.CONFIRMED ||
                order.paymentReservationId !== paymentId
            ) {
                throw new ConflictException(
                    'Sipariş bu rezervasyonla ödenmiş durumuna geçirilemez',
                );
            }

            reservation.state = OrderPaymentReservationState.PAID;
            await manager.save(OrderPaymentReservation, reservation);

            order.status = OrderStatus.PAID;
            return manager.save(Order, order);
        });
    }

    async releasePayment(
        orderId: string,
        paymentId: string,
        userId: string,
    ): Promise<Order> {
        try {
            return await this.dataSource.transaction(async (manager) => {
                const order = await manager.findOne(Order, {
                    where: { id: orderId, userId },
                    lock: { mode: 'pessimistic_write' },
                });

                if (!order) {
                    throw new NotFoundException('Sipariş bulunamadı');
                }

                const reservation = await manager.findOne(OrderPaymentReservation, {
                    where: { paymentId },
                    lock: { mode: 'pessimistic_write' },
                });

                if (!reservation) {
                    await manager.insert(OrderPaymentReservation, {
                        paymentId,
                        orderId,
                        userId,
                        state: OrderPaymentReservationState.RELEASED,
                    });
                    return order;
                }

                if (
                    reservation.orderId !== orderId ||
                    reservation.userId !== userId
                ) {
                    throw new ConflictException(
                        'Ödeme rezervasyonu başka bir siparişle eşleşiyor',
                    );
                }

                if (reservation.state === OrderPaymentReservationState.PAID) {
                    throw new ConflictException(
                        'Tamamlanmış ödeme rezervasyonu serbest bırakılamaz',
                    );
                }

                if (reservation.state === OrderPaymentReservationState.RELEASED) {
                    return order;
                }

                reservation.state = OrderPaymentReservationState.RELEASED;
                await manager.save(OrderPaymentReservation, reservation);

                if (order.paymentReservationId === paymentId) {
                    order.paymentReservationId = null;
                    return manager.save(Order, order);
                }

                return order;
            });
        } catch (error: unknown) {
            if (
                error instanceof QueryFailedError &&
                (error.driverError as { code?: string })?.code === '23505'
            ) {
                throw new ConflictException('Ödeme rezervasyonu çakışması oluştu');
            }
            throw error;
        }
    }
}
