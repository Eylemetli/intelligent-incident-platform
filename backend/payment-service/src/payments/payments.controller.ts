import {
    Body,
    Controller,
    Post,
    Req,
    UseGuards,
    ParseUUIDPipe,
    Param,
    Patch,
} from '@nestjs/common';

import { PaymentsService } from './payments.service';
import { CreatePaymentDto } from './dto/create-payment.dto';
import { ProcessPaymentDto } from './dto/process-payment.dto';

import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { UserRole } from '../auth/enums/user-role.enum';

import type {
    AuthenticatedRequest,
} from '../auth/interfaces/authenticated-request.interface';

@Controller('payments')
@UseGuards(JwtAuthGuard, RolesGuard)
export class PaymentsController {
    constructor(
        private readonly paymentsService: PaymentsService,
    ) { }

    @Post()
    create(
        @Body() dto: CreatePaymentDto,
        @Req() request: AuthenticatedRequest,
    ) {
        const token = request.headers.authorization!.split(' ')[1];

        return this.paymentsService.create(
            dto,
            request.user!.sub,
            token,
        );
    }

    // Ödeme simülasyonunu yalnızca admin ve manager yapabilir.
    @Patch(':id/process')
    @Roles(UserRole.ADMIN, UserRole.MANAGER)
    process(
        @Param('id', ParseUUIDPipe) id: string,
        @Body() dto: ProcessPaymentDto,
        @Req() request: AuthenticatedRequest,
    ) {
        return this.paymentsService.process(
            id,
            request.user!.sub,
            dto,
        );
    }
}