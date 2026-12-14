
import { Injectable, NotFoundException, ConflictException, } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { randomUUID } from 'crypto';
import { Order, OrderStatus } from './entities/order.entity';
import { CreateOrderDto } from './dto/create-order.dto';

@Injectable()
export class OrdersService {
    constructor(
        //TypeORM üzerinden orders tablosuna erişiyoruz.
        @InjectRepository(Order)
        private readonly orderRepository: Repository<Order>,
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
            .where('id = :id AND userId = :userId AND status IN (:...allowedStatuses)', {
                id,
                userId,
                allowedStatuses: [OrderStatus.PENDING, OrderStatus.CONFIRMED],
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


}
