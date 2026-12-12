import {
    Body,
    Controller,
    Get,
    Param,
    ParseUUIDPipe,
    Patch,
    Post,
    UseGuards,
} from '@nestjs/common';

import { IncidentsService } from './incidents.service';
import { CreateIncidentDto } from './dto/create-incident.dto';
import { UpdateIncidentStatusDto } from './dto/update-incident-status.dto';

import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { IncidentSource } from './entities/incident.entity';
import { UserRole } from '../auth/enums/user-role.enum';

@Controller('incidents')
@UseGuards(JwtAuthGuard, RolesGuard)
export class IncidentsController {
    constructor(
        private readonly incidentsService: IncidentsService,
    ) { }

    @Post()
    @Roles(UserRole.ADMIN, UserRole.MANAGER)
    create(@Body() dto: CreateIncidentDto) {
        return this.incidentsService.create(
            dto,
            IncidentSource.MANUAL,
        );
    }

    @Get()
    @Roles(
        UserRole.ADMIN,
        UserRole.MANAGER,
        UserRole.DEVELOPER,
    )
    findAll() {
        return this.incidentsService.findAll();
    }

    @Get(':id')
    @Roles(
        UserRole.ADMIN,
        UserRole.MANAGER,
        UserRole.DEVELOPER,
    )
    findOne(
        @Param('id', ParseUUIDPipe) id: string,
    ) {
        return this.incidentsService.findOne(id);
    }

    @Patch(':id/status')
    @Roles(UserRole.ADMIN, UserRole.MANAGER)
    updateStatus(
        @Param('id', ParseUUIDPipe) id: string,
        @Body() dto: UpdateIncidentStatusDto,
    ) {
        return this.incidentsService.updateStatus(id, dto);
    }
}