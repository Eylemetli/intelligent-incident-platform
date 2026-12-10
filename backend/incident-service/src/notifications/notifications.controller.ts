import {
    Body,
    Controller,
    Post,
    Patch,
    Param,
    UseGuards,
    HttpCode,
    HttpStatus,
    ParseUUIDPipe,
    ConflictException,
} from '@nestjs/common';

import { NotificationsService } from './notifications.service';
import { NotificationLockDto } from './dto/notification-lock.dto';
import { NotificationFailureDto } from './dto/notification-failure.dto';
import { NotificationClaimResponseDto } from './dto/notification-claim-response.dto';
import { InternalServiceGuard } from '../auth/guards/internal-service.guard';

@Controller('notifications/internal')
@UseGuards(InternalServiceGuard)
export class NotificationsController {

    constructor(
        private readonly notificationsService: NotificationsService,
    ) { }

    // Gönderilmeyi bekleyen bildirimleri al ve kilitle.
    @Post('claim')
    @HttpCode(HttpStatus.OK)
    async claim(): Promise<NotificationClaimResponseDto[]> {
        return this.notificationsService.claimDeliveriesForWorker();
    }

    // Gönderim öncesinde kilit süresini yenile.
    @Post(':id/renew')
    @HttpCode(HttpStatus.OK)
    async renew(
        @Param('id', new ParseUUIDPipe({ version: '4' }))
        id: string,
        @Body() dto: NotificationLockDto,
    ) {
        const renewed = await this.notificationsService.renewLease(
            id,
            dto.lockId,
        );

        if (!renewed) {
            throw new ConflictException(
                'Notification lease could not be renewed',
            );
        }

        return { success: true };
    }

    // Başarılı gönderimi kaydet.
    @Patch(':id/sent')
    async markAsSent(
        @Param('id', new ParseUUIDPipe({ version: '4' }))
        id: string,
        @Body() dto: NotificationLockDto,
    ) {
        const updated = await this.notificationsService.markAsSent(
            id,
            dto.lockId,
        );

        if (!updated) {
            throw new ConflictException(
                'Notification could not be marked as sent',
            );
        }

        return { success: true };
    }

    // Başarısız gönderimi kaydet ve retry planla.
    @Patch(':id/failed')
    async markAsFailed(
        @Param('id', new ParseUUIDPipe({ version: '4' }))
        id: string,
        @Body() dto: NotificationFailureDto,
    ) {
        const updated = await this.notificationsService.markAsFailed(
            id,
            dto.lockId,
            dto.errorMessage,
        );

        if (!updated) {
            throw new ConflictException(
                'Notification could not be marked as failed',
            );
        }

        return { success: true };
    }
}