import 'reflect-metadata';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ROLES_KEY } from '../auth/decorators/roles.decorator';
import { CreateIncidentDto } from './dto/create-incident.dto';
import { CreateInternalIncidentDto } from './dto/create-internal-incident.dto';
import { MonitoringAlertDto } from './dto/monitoring-alert.dto';
import { UpdateIncidentStatusDto } from './dto/update-incident-status.dto';
import {
  IncidentSeverity,
  IncidentSource,
  IncidentStatus,
} from './entities/incident.entity';
import { MonitoringAlertStatus } from './enums/monitoring-alert-status.enum';
import { IncidentsController } from './incidents.controller';
import { IncidentsService } from './incidents.service';
import { InternalIncidentsController } from './internal-incidents.controller';
import { MonitoringAlertsController } from './monitoring-alerts.controller';
import { UserRole } from '../auth/enums/user-role.enum';

describe('Incidents Controllers & DTOs', () => {
  let incidentsController: IncidentsController;
  let internalController: InternalIncidentsController;
  let alertsController: MonitoringAlertsController;

  const incidentsService = {
    create: jest.fn(),
    findAll: jest.fn(),
    findOne: jest.fn(),
    updateStatus: jest.fn(),
    processMonitoringAlert: jest.fn(),
  };

  const incidentId = '550e8400-e29b-41d4-a716-446655440000';
  const eventId = '550e8400-e29b-41d4-a716-446655440001';

  beforeEach(async () => {
    jest.resetAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [
        IncidentsController,
        InternalIncidentsController,
        MonitoringAlertsController,
      ],
      providers: [
        {
          provide: IncidentsService,
          useValue: incidentsService,
        },
        {
          provide: JwtService,
          useValue: { verifyAsync: jest.fn() },
        },
        {
          provide: ConfigService,
          useValue: { getOrThrow: jest.fn().mockReturnValue('internal-key') },
        },
        Reflector,
      ],
    }).compile();

    incidentsController = module.get<IncidentsController>(IncidentsController);
    internalController = module.get<InternalIncidentsController>(
      InternalIncidentsController,
    );
    alertsController = module.get<MonitoringAlertsController>(
      MonitoringAlertsController,
    );
  });

  it('IncidentsController metodları servisi doğru source ile çağırmalı ve @Roles metadata taşımalı', async () => {
    const dto: CreateIncidentDto = {
      title: 'Manual Incident',
      description: 'Details',
      sourceService: 'order-service',
      severity: IncidentSeverity.HIGH,
    };
    const created = { id: incidentId, source: IncidentSource.MANUAL };
    incidentsService.create.mockResolvedValue(created);
    incidentsService.findAll.mockResolvedValue([created]);
    incidentsService.findOne.mockResolvedValue(created);
    incidentsService.updateStatus.mockResolvedValue({
      ...created,
      status: IncidentStatus.RESOLVED,
    });

    expect(await incidentsController.create(dto)).toEqual(created);
    expect(incidentsService.create).toHaveBeenCalledWith(
      dto,
      IncidentSource.MANUAL,
    );

    expect(await incidentsController.findAll()).toEqual([created]);
    expect(await incidentsController.findOne(incidentId)).toEqual(created);
    expect(
      await incidentsController.updateStatus(incidentId, {
        status: IncidentStatus.RESOLVED,
      }),
    ).toEqual(expect.objectContaining({ status: IncidentStatus.RESOLVED }));

    expect(
      Reflect.getMetadata(
        ROLES_KEY,
        IncidentsController.prototype.create,
      ),
    ).toEqual([
      UserRole.ADMIN,
      UserRole.MANAGER,
    ]);

    expect(
      Reflect.getMetadata(
        ROLES_KEY,
        IncidentsController.prototype.findAll,
      ),
    ).toEqual([
      UserRole.ADMIN,
      UserRole.MANAGER,
      UserRole.DEVELOPER,
    ]);

    expect(
      Reflect.getMetadata(
        ROLES_KEY,
        IncidentsController.prototype.findOne,
      ),
    ).toEqual([
      UserRole.ADMIN,
      UserRole.MANAGER,
      UserRole.DEVELOPER,
    ]);

    expect(
      Reflect.getMetadata(
        ROLES_KEY,
        IncidentsController.prototype.updateStatus,
      ),
    ).toEqual([
      UserRole.ADMIN,
      UserRole.MANAGER,
    ]);
  });

  it('InternalIncidentsController APPLICATION kaynağıyla create çağırmalı', async () => {
    const dto: CreateInternalIncidentDto = {
      eventId,
      title: 'Payment Failed',
      description: 'Outbox error',
      sourceService: 'payment-service',
      severity: IncidentSeverity.HIGH,
    };
    const created = { id: incidentId, source: IncidentSource.APPLICATION };
    incidentsService.create.mockResolvedValue(created);

    expect(await internalController.create(dto)).toEqual(created);
    expect(incidentsService.create).toHaveBeenCalledWith(
      dto,
      IncidentSource.APPLICATION,
    );
  });

  it('MonitoringAlertsController processMonitoringAlert çağırmalı', async () => {
    const dto: MonitoringAlertDto = {
      alertName: 'HighErrorRate',
      fingerprint: 'fp-1',
      status: MonitoringAlertStatus.FIRING,
      sourceService: 'payment-service',
      severity: IncidentSeverity.CRITICAL,
      title: 'High Error Rate',
      description: '5xx spike detected',
      startsAt: '2026-12-10T10:00:00Z',
    };
    const result = { id: incidentId, source: IncidentSource.MONITORING };
    incidentsService.processMonitoringAlert.mockResolvedValue(result);

    expect(await alertsController.processAlert(dto)).toEqual(result);
    expect(incidentsService.processMonitoringAlert).toHaveBeenCalledWith(dto);
  });

  describe('DTO Validations', () => {
    it('CreateIncidentDto ve CreateInternalIncidentDto doğrulaması', async () => {
      const invalidInternal = plainToInstance(CreateInternalIncidentDto, {
        title: '',
        description: '',
        sourceService: '',
        eventId: 'not-uuid',
      });
      const errors = await validate(invalidInternal);
      expect(errors.map((e) => e.property)).toEqual(
        expect.arrayContaining([
          'title',
          'description',
          'sourceService',
          'eventId',
        ]),
      );

      const validInternal = plainToInstance(CreateInternalIncidentDto, {
        title: 'Valid',
        description: 'Valid description',
        sourceService: 'payment-service',
        eventId,
      });
      expect(await validate(validInternal)).toHaveLength(0);
    });

    it('UpdateIncidentStatusDto yalnızca geçerli enum değerlerini kabul etmeli', async () => {
      const invalid = plainToInstance(UpdateIncidentStatusDto, {
        status: 'invalid-status',
      });
      expect((await validate(invalid)).map((e) => e.property)).toContain(
        'status',
      );

      const valid = plainToInstance(UpdateIncidentStatusDto, {
        status: IncidentStatus.INVESTIGATING,
      });
      expect(await validate(valid)).toHaveLength(0);
    });

    it('MonitoringAlertDto startsAt timezone formatını ve RESOLVED için endsAt zorunluluğunu doğrulamalı', async () => {
      const missingEndsAt = plainToInstance(MonitoringAlertDto, {
        alertName: 'ServiceDown',
        fingerprint: 'fp-123',
        status: MonitoringAlertStatus.RESOLVED,
        sourceService: 'payment-service',
        severity: IncidentSeverity.CRITICAL,
        title: 'Down',
        description: 'Down desc',
        startsAt: '2026-12-10T10:00:00', // timezone offset eksik
      });
      const errors = await validate(missingEndsAt);
      expect(errors.map((e) => e.property)).toEqual(
        expect.arrayContaining(['startsAt', 'endsAt']),
      );

      const validFiring = plainToInstance(MonitoringAlertDto, {
        alertName: 'ServiceDown',
        fingerprint: 'fp-123',
        status: MonitoringAlertStatus.FIRING,
        sourceService: 'payment-service',
        severity: IncidentSeverity.HIGH,
        title: 'Down',
        description: 'Down desc',
        startsAt: '2026-12-10T10:00:00+03:00',
      });
      expect(await validate(validFiring)).toHaveLength(0);
    });
  });
});
