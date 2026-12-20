import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AuthModule } from '../auth/auth.module';
import { NotificationsService } from './notifications.service';
import { NotificationsController } from './notifications.controller';
import { PublicNotificationsController } from './public-notifications.controller';
import { NotificationDelivery } from './entities/notification-delivery.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([NotificationDelivery]),
    AuthModule,
  ],
  controllers: [NotificationsController, PublicNotificationsController],
  providers: [NotificationsService],
  exports: [NotificationsService],
})
export class NotificationsModule { }