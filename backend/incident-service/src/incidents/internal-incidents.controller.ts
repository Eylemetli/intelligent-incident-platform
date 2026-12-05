import {
    Body,
    Controller,
    Post,
    UseGuards,
} from '@nestjs/common';

import { IncidentsService } from './incidents.service';
import { CreateInternalIncidentDto } from './dto/create-internal-incident.dto';
import { InternalServiceGuard } from '../auth/guards/internal-service.guard';
import { IncidentSource } from './entities/incident.entity';

@Controller('incidents/internal')
@UseGuards(InternalServiceGuard)
export class InternalIncidentsController {
    constructor(
        private readonly incidentsService: IncidentsService,
    ) { }

    @Post()
    create(@Body() dto: CreateInternalIncidentDto) {
        return this.incidentsService.create(
            dto,
            IncidentSource.APPLICATION,
        );
    }
}