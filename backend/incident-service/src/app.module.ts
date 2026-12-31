import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { Incident } from './incidents/entities/incident.entity';
import { RemediationAttempt } from './incidents/entities/remediation-attempt.entity';
import { IncidentsModule } from './incidents/incidents.module';
import { HealthModule } from './health/health.module';
import { MetricsModule } from './metrics/metrics.module';
import { NotificationsModule } from './notifications/notifications.module';
import { NotificationDelivery } from './notifications/entities/notification-delivery.entity';
import { envValidationSchema } from './config/env.validation';
import { remediationConfig } from './config/remediation.config';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validationSchema: envValidationSchema,
      load: [remediationConfig],
    }),

    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        type: 'postgres',
        host: configService.getOrThrow<string>('DB_HOST'),
        port: Number(
          configService.getOrThrow<string>('DB_PORT'),
        ),
        username: configService.getOrThrow<string>('DB_USERNAME'),
        password: configService.getOrThrow<string>('DB_PASSWORD'),
        database: configService.getOrThrow<string>('DB_DATABASE'),
        entities: [Incident, RemediationAttempt, NotificationDelivery],
        synchronize: false,
      }),
    }),

    IncidentsModule,

    HealthModule,

    MetricsModule,

    NotificationsModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule { }