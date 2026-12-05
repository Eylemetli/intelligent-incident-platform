import {
    Body,
    Controller,
    HttpCode,
    HttpStatus,
    Post,
    UseGuards,
} from '@nestjs/common';

import { IncidentsService } from './incidents.service';
import { MonitoringAlertDto } from './dto/monitoring-alert.dto';
import { InternalServiceGuard } from '../auth/guards/internal-service.guard';

@Controller('incidents/alerts')
@UseGuards(InternalServiceGuard)
export class MonitoringAlertsController {
    constructor(
        private readonly incidentsService: IncidentsService,
    ) { }

    // Monitoring sisteminden gelen alarmlari isle.
    @Post()
    @HttpCode(HttpStatus.OK)
    processAlert(@Body() dto: MonitoringAlertDto) {
        return this.incidentsService.processMonitoringAlert(dto);
    }
}