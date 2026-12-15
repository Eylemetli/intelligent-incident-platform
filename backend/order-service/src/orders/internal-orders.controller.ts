import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { InternalServiceGuard } from '../auth/guards/internal-service.guard';
import { PaymentReservationDto } from './dto/payment-reservation.dto';
import { OrdersService } from './orders.service';

@Controller('internal/orders')
@UseGuards(InternalServiceGuard)
export class InternalOrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Post(':id/reserve-payment')
  @HttpCode(HttpStatus.OK)
  reservePayment(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PaymentReservationDto,
  ) {
    return this.ordersService.reservePayment(id, dto.paymentId, dto.userId);
  }

  @Post(':id/mark-paid')
  @HttpCode(HttpStatus.OK)
  markPaid(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PaymentReservationDto,
  ) {
    return this.ordersService.markPaid(id, dto.paymentId, dto.userId);
  }

  @Post(':id/release-payment')
  @HttpCode(HttpStatus.OK)
  releasePayment(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PaymentReservationDto,
  ) {
    return this.ordersService.releasePayment(id, dto.paymentId, dto.userId);
  }
}
