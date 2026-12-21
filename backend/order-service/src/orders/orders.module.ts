import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OrdersController } from './orders.controller';
import { InternalOrdersController } from './internal-orders.controller';
import { OrdersService } from './orders.service';
import { Order } from './entities/order.entity';
import { OrderPaymentReservation } from './entities/order-payment-reservation.entity';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([Order, OrderPaymentReservation]),
    AuthModule,
  ],
  controllers: [OrdersController, InternalOrdersController],
  providers: [OrdersService],
})
export class OrdersModule { }