import {
    Body,
    Controller,
    Get,
    Post,
    Req,
    UseGuards,
    ParseUUIDPipe,
    Param,
    Patch,
} from '@nestjs/common';

import { PaymentsService } from './payments.service';
import { Payment } from './entities/payment.entity';

function toPublicPayment(
    payment: Payment,
): Omit<
    Payment,
    | 'processingState'
    | 'processingResult'
    | 'processingFailureReason'
    | 'recoveryAttempts'
    | 'recoveryNextAttemptAt'
    | 'recoveryLockedAt'
    | 'recoveryLockedBy'
    | 'recoveryLastError'
> {
    const {
        processingState: _ps,
        processingResult: _pr,
        processingFailureReason: _pfr,
        recoveryAttempts: _ra,
        recoveryNextAttemptAt: _rna,
        recoveryLockedAt: _rla,
        recoveryLockedBy: _rlb,
        recoveryLastError: _rle,
        ...publicPayment
    } = payment;
    return publicPayment;
}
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
    async create(
        @Body() dto: CreatePaymentDto,
        @Req() request: AuthenticatedRequest,
    ) {
        const token = request.headers.authorization!.split(' ')[1];

        return toPublicPayment(
            await this.paymentsService.create(
                dto,
                request.user!.sub,
                token,
            ),
        );
    }

    @Get()
    async findAll(@Req() request: AuthenticatedRequest) {
        const payments = await this.paymentsService.findAll(request.user!.sub);
        return payments.map(toPublicPayment);
    }

    @Get(':id')
    async findOne(
        @Param('id', ParseUUIDPipe) id: string,
        @Req() request: AuthenticatedRequest,
    ) {
        return toPublicPayment(
            await this.paymentsService.findOne(id, request.user!.sub),
        );
    }

    // Ödeme simülasyonunu yalnızca admin ve manager yapabilir.
    @Patch(':id/process')
    @Roles(UserRole.ADMIN, UserRole.MANAGER)
    async process(
        @Param('id', ParseUUIDPipe) id: string,
        @Body() dto: ProcessPaymentDto,
        @Req() request: AuthenticatedRequest,
    ) {
        return toPublicPayment(
            await this.paymentsService.process(
                id,
                request.user!.sub,
                dto,
            ),
        );
    }
}