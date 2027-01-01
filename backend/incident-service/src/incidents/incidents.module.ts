import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { Incident } from './entities/incident.entity';
import { RemediationAttempt } from './entities/remediation-attempt.entity';
import { IncidentsController } from './incidents.controller';
import { InternalIncidentsController } from './internal-incidents.controller';
import { IncidentsService } from './incidents.service';
import { RemediationPolicyService } from './remediation-policy.service';
import { RemediationEvidenceProvider } from './remediation-evidence.provider';
import { RemediationExecutionProvider } from './remediation-execution.provider';
import { RemediationsService } from './remediations.service';
import { AuthModule } from '../auth/auth.module';
import { InternalServiceGuard } from '../auth/guards/internal-service.guard';
import { RemediationInternalGuard } from '../auth/guards/remediation-internal.guard';
import { MonitoringAlertsController } from './monitoring-alerts.controller';
import { RemediationsController } from './remediations.controller';
import { NotificationsModule } from '../notifications/notifications.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([Incident, RemediationAttempt]),
    AuthModule,
    NotificationsModule,
  ],
  controllers: [
    IncidentsController,
    InternalIncidentsController,
    MonitoringAlertsController,
    RemediationsController,
  ],
  providers: [
    IncidentsService,
    RemediationPolicyService,
    RemediationEvidenceProvider,
    RemediationExecutionProvider,
    RemediationsService,
    InternalServiceGuard,
    RemediationInternalGuard,
  ],
})
export class IncidentsModule { }