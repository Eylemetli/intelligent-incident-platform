import {
    Body,
    Controller,
    Get,
    Param,
    ParseUUIDPipe,
    Post,
    Req,
    Patch,
    UseGuards,
} from '@nestjs/common';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { OrdersService } from './orders.service';
import { CreateOrderDto } from './dto/create-order.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import type { AuthenticatedRequest } from '../auth/interfaces/authenticated-request.interface';
import { UserRole } from '../auth/enums/user-role.enum';
import { Order } from './entities/order.entity';

function toPublicOrder(order: Order): Omit<Order, 'paymentReservationId'> {
    const { paymentReservationId: _ignored, ...publicOrder } = order;
    return publicOrder;
}

@Controller('orders')
@UseGuards(JwtAuthGuard)
export class OrdersController {
    constructor(
        private readonly ordersService: OrdersService,
    ) { }


    @Post()
    async create(
        @Body() dto: CreateOrderDto,
        @Req() request: AuthenticatedRequest,
    ) {
        return toPublicOrder(await this.ordersService.create(dto, request.user!.sub));
    }


    @Get()
    async findAll(@Req() request: AuthenticatedRequest) {
        const orders = await this.ordersService.findAll(request.user!.sub);
        return orders.map(toPublicOrder);
    }

    @Get(':id')
    async findOne(
        @Param('id', ParseUUIDPipe) id: string,
        @Req() request: AuthenticatedRequest,
    ) {
        return toPublicOrder(await this.ordersService.findOne(id, request.user!.sub));
    }

    @Patch(':id/cancel')
    async cancel(
        @Param('id', ParseUUIDPipe) id: string,
        @Req() request: AuthenticatedRequest,
    ) {
        return toPublicOrder(await this.ordersService.cancel(id, request.user!.sub));
    }
    //endpoint hem JWT doğrulamasından hem de rol kontrolünden geçer.
    @Patch(':id/confirm')
    @UseGuards(RolesGuard)
    @Roles(UserRole.ADMIN, UserRole.MANAGER)
    async confirm(
        @Param('id', ParseUUIDPipe) id: string,
        @Req() request: AuthenticatedRequest,
    ) {
        return toPublicOrder(await this.ordersService.confirm(id, request.user!.sub));
    }


}
