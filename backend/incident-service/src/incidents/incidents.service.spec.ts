import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
    ConflictException,
    NotFoundException,
    BadRequestException,
} from '@nestjs/common';

import { IncidentsService } from './incidents.service';
import {
    Incident,
    IncidentSeverity,
    IncidentStatus,
    IncidentSource,
} from './entities/incident.entity';
import { DataSource, QueryFailedError } from 'typeorm';
import { MonitoringAlertDto } from './dto/monitoring-alert.dto';
import { MonitoringAlertStatus } from './enums/monitoring-alert-status.enum';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationEventType } from '../notifications/enums/notification-event-type.enum';

describe('IncidentsService', () => {
    let service: IncidentsService;

    const queryBuilder = {
        update: jest.fn(),
        set: jest.fn(),
        where: jest.fn(),
        andWhere: jest.fn(),
        execute: jest.fn(),
    };

    const repository = {
        create: jest.fn(),
        save: jest.fn(),
        find: jest.fn(),
        findOne: jest.fn(),
        createQueryBuilder: jest.fn(),
    };

    // Transaction içerisindeki repository erişimi.
    const entityManager = {
        getRepository: jest.fn(),
    };

    // TypeORM transaction mekanizması.
    const dataSource = {
        transaction: jest.fn(),
    };

    // Bildirim servisi.
    const notificationsService = {
        createDeliveries: jest.fn(),
    };

    const makeIncident = (
        overrides: Partial<Incident> = {},
    ): Incident =>
        ({
            id: 'incident-123',
            title: 'Payment Service Hatası',
            description: 'Ödeme başarısız oldu',
            sourceService: 'payment-service',
            source: IncidentSource.MANUAL,
            alertName: null,
            alertFingerprint: null,
            alertStartsAt: null,
            severity: IncidentSeverity.HIGH,
            status: IncidentStatus.OPEN,
            errorCode: 'PAYMENT_FAILED',
            eventId: null,
            resolvedAt: null,
            createdAt: new Date(),
            updatedAt: new Date(),
            ...overrides,
        }) as Incident;

    const makeMonitoringAlert = (
        overrides: Partial<MonitoringAlertDto> = {},
    ): MonitoringAlertDto => ({
        alertName: 'ServiceDown',
        fingerprint: 'b7c91d4e56f209a1',
        status: MonitoringAlertStatus.FIRING,
        sourceService: 'payment-service',
        severity: IncidentSeverity.CRITICAL,
        title: 'Payment Service Down',
        description: 'Payment Service is unreachable.',
        startsAt: '2026-12-05T15:00:00Z',
        ...overrides,
    });

    beforeEach(async () => {
        jest.resetAllMocks();

        // QueryBuilder zincirleme metotlarını taklit et.
        repository.createQueryBuilder.mockReturnValue(queryBuilder);

        queryBuilder.update.mockReturnThis();
        queryBuilder.set.mockReturnThis();
        queryBuilder.where.mockReturnThis();
        queryBuilder.andWhere.mockReturnThis();

        queryBuilder.execute.mockResolvedValue({
            affected: 1,
        });

        // Transaction içerisindeki repository.
        entityManager.getRepository.mockReturnValue(repository);

        // Transaction callback'ini mock manager ile çalıştır.
        dataSource.transaction.mockImplementation(
            async (callback) => callback(entityManager),
        );

        // Gerçek bildirim kaydı oluşturulmasını engelle.
        notificationsService.createDeliveries.mockResolvedValue([]);

        const module: TestingModule =
            await Test.createTestingModule({
                providers: [
                    IncidentsService,
                    {
                        provide: getRepositoryToken(Incident),
                        useValue: repository,
                    },
                    {
                        provide: DataSource,
                        useValue: dataSource,
                    },
                    {
                        provide: NotificationsService,
                        useValue: notificationsService,
                    },
                ],
            }).compile();

        service = module.get<IncidentsService>(
            IncidentsService,
        );
    });

    describe('create', () => {
        it('yeni incident oluşturmalı', async () => {
            const dto = {
                title: 'Payment Service Hatası',
                description: 'Ödeme başarısız oldu',
                sourceService: 'payment-service',
                severity: IncidentSeverity.HIGH,
                errorCode: 'PAYMENT_FAILED',
            };

            const incident = makeIncident();

            repository.create.mockReturnValue(incident);
            repository.save.mockResolvedValue(incident);

            const result = await service.create(dto);

            expect(repository.create).toHaveBeenCalledWith({
                title: dto.title,
                description: dto.description,
                sourceService: dto.sourceService,
                severity: IncidentSeverity.HIGH,
                status: IncidentStatus.OPEN,
                errorCode: 'PAYMENT_FAILED',
                resolvedAt: null,
                eventId: null,
                source: IncidentSource.MANUAL,
                alertName: null,
                alertFingerprint: null,
                alertStartsAt: null,
            });

            expect(repository.save).toHaveBeenCalledWith(
                incident,
            );

            expect(result).toEqual(incident);
        });

        it('severity verilmezse medium olmalı', async () => {
            const dto = {
                title: 'Order Service Hatası',
                description: 'Sipariş oluşturulamadı',
                sourceService: 'order-service',
            };

            const incident = makeIncident({
                severity: IncidentSeverity.MEDIUM,
                errorCode: null,
            });

            repository.create.mockReturnValue(incident);
            repository.save.mockResolvedValue(incident);

            await service.create(dto);

            expect(repository.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    severity: IncidentSeverity.MEDIUM,
                    errorCode: null,
                    status: IncidentStatus.OPEN,
                    eventId: null,
                }),
            );
        });
        it('aynı eventId tekrar gelirse mevcut incident dönmeli', async () => {
            const eventId = '550e8400-e29b-41d4-a716-446655440000';

            const existingIncident = makeIncident({
                eventId,
            });

            repository.findOne.mockResolvedValue(existingIncident);

            const result = await service.create({
                eventId,
                title: 'Ödeme hatası',
                description: 'Ödeme başarısız',
                sourceService: 'payment-service',
                severity: IncidentSeverity.HIGH,
            }, IncidentSource.APPLICATION);

            expect(result).toEqual(existingIncident);
            expect(repository.create).not.toHaveBeenCalled();
            expect(repository.save).not.toHaveBeenCalled();
        });

        it('yeni eventId ile incident oluşturmalı', async () => {
            const eventId = '550e8400-e29b-41d4-a716-446655440000';

            const incident = makeIncident({
                eventId,
                source: IncidentSource.APPLICATION,
            });

            repository.findOne.mockResolvedValue(null);
            repository.create.mockReturnValue(incident);
            repository.save.mockResolvedValue(incident);

            const result = await service.create({
                eventId,
                title: 'Ödeme hatası',
                description: 'Ödeme başarısız',
                sourceService: 'payment-service',
                severity: IncidentSeverity.HIGH,
            }, IncidentSource.APPLICATION);

            expect(result.eventId).toBe(eventId);
            expect(repository.save).toHaveBeenCalledTimes(1);
        });
    });

    describe('findAll', () => {
        it('incident kayıtlarını yeniden eskiye listelemeli', async () => {
            const incidents = [
                makeIncident({ id: 'incident-2' }),
                makeIncident({ id: 'incident-1' }),
            ];

            repository.find.mockResolvedValue(incidents);

            const result = await service.findAll();

            expect(repository.find).toHaveBeenCalledWith({
                order: {
                    createdAt: 'DESC',
                },
            });

            expect(result).toEqual(incidents);
        });

        it('kayıt yoksa boş dizi dönmeli', async () => {
            repository.find.mockResolvedValue([]);

            const result = await service.findAll();

            expect(result).toEqual([]);
        });
    });

    describe('findOne', () => {
        it('ID ile incident getirmeli', async () => {
            const incident = makeIncident();

            repository.findOne.mockResolvedValue(incident);

            const result = await service.findOne(
                'incident-123',
            );

            expect(repository.findOne).toHaveBeenCalledWith({
                where: {
                    id: 'incident-123',
                },
            });

            expect(result).toEqual(incident);
        });

        it('incident bulunamazsa 404 dönmeli', async () => {
            repository.findOne.mockResolvedValue(null);

            await expect(
                service.findOne('invalid-id'),
            ).rejects.toThrow(NotFoundException);
        });
    });

    describe('updateStatus', () => {

        it('incident investigating durumuna geçmeli', async () => {
            const incident = makeIncident();

            const updatedIncident = makeIncident({
                status: IncidentStatus.INVESTIGATING,
            });

            // Ilk okuma eski, ikinci okuma guncel kaydi dondurur.
            repository.findOne
                .mockResolvedValueOnce(incident)
                .mockResolvedValueOnce(updatedIncident);

            const result = await service.updateStatus(
                'incident-123',
                {
                    status: IncidentStatus.INVESTIGATING,
                },
            );

            expect(result.status).toBe(
                IncidentStatus.INVESTIGATING,
            );

            expect(result.resolvedAt).toBeNull();

            expect(queryBuilder.set).toHaveBeenCalledWith({
                status: IncidentStatus.INVESTIGATING,
                resolvedAt: null,
            });

            expect(queryBuilder.execute).toHaveBeenCalledTimes(1);
            expect(repository.save).not.toHaveBeenCalled();
        });

        it('incident resolved durumuna geçmeli', async () => {
            const incident = makeIncident();

            const updatedIncident = makeIncident({
                status: IncidentStatus.RESOLVED,
                resolvedAt: new Date(),
            });

            repository.findOne
                .mockResolvedValueOnce(incident)
                .mockResolvedValueOnce(updatedIncident);

            const result = await service.updateStatus(
                'incident-123',
                {
                    status: IncidentStatus.RESOLVED,
                },
            );

            expect(result.status).toBe(IncidentStatus.RESOLVED);
            expect(result.resolvedAt).toBeInstanceOf(Date);

            expect(queryBuilder.set).toHaveBeenCalledWith({
                status: IncidentStatus.RESOLVED,
                resolvedAt: expect.any(Date),
            });

            expect(queryBuilder.where).toHaveBeenCalledWith(
                'id = :id',
                { id: 'incident-123' },
            );

            expect(queryBuilder.andWhere).toHaveBeenCalledWith(
                'status != :status',
                { status: IncidentStatus.RESOLVED },
            );

            expect(queryBuilder.execute).toHaveBeenCalledTimes(1);
        });

        it('resolved incident yeniden açılamamalı', async () => {
            const incident = makeIncident({
                status: IncidentStatus.RESOLVED,
                resolvedAt: new Date(),
            });

            repository.findOne.mockResolvedValue(incident);

            await expect(
                service.updateStatus('incident-123', {
                    status: IncidentStatus.OPEN,
                }),
            ).rejects.toThrow(ConflictException);

            expect(repository.createQueryBuilder)
                .not.toHaveBeenCalled();

            expect(repository.save).not.toHaveBeenCalled();
        });

        it('resolved incident tekrar resolved yapılırsa tarih korunmalı', async () => {
            const resolvedDate = new Date(
                '2026-11-01T10:00:00Z',
            );

            const incident = makeIncident({
                status: IncidentStatus.RESOLVED,
                resolvedAt: resolvedDate,
            });

            repository.findOne.mockResolvedValue(incident);

            const result = await service.updateStatus(
                'incident-123',
                {
                    status: IncidentStatus.RESOLVED,
                },
            );

            expect(result.resolvedAt).toBe(resolvedDate);

            expect(repository.createQueryBuilder)
                .not.toHaveBeenCalled();

            expect(repository.save).not.toHaveBeenCalled();
        });

        it('incident bulunamazsa 404 dönmeli', async () => {
            repository.findOne.mockResolvedValue(null);

            await expect(
                service.updateStatus('invalid-id', {
                    status: IncidentStatus.RESOLVED,
                }),
            ).rejects.toThrow(NotFoundException);

            expect(repository.createQueryBuilder)
                .not.toHaveBeenCalled();
        });

        it('eşzamanlı çözülme sırasında incident yeniden açılamamalı', async () => {
            const incident = makeIncident();

            const resolvedIncident = makeIncident({
                status: IncidentStatus.RESOLVED,
                resolvedAt: new Date(),
            });

            repository.findOne
                .mockResolvedValueOnce(incident)
                .mockResolvedValueOnce(resolvedIncident);

            // Baska bir istek kaydi cozumledigi icin UPDATE yapilamaz.
            queryBuilder.execute.mockResolvedValueOnce({
                affected: 0,
            });

            await expect(
                service.updateStatus('incident-123', {
                    status: IncidentStatus.INVESTIGATING,
                }),
            ).rejects.toThrow(ConflictException);

            expect(queryBuilder.andWhere).toHaveBeenCalledWith(
                'status != :status',
                { status: IncidentStatus.RESOLVED },
            );

            expect(queryBuilder.execute).toHaveBeenCalledTimes(1);
            expect(repository.save).not.toHaveBeenCalled();
        });

        it('eşzamanlı çözülme isteklerinde ilk çözülme tarihi korunmalı', async () => {
            const incident = makeIncident();

            const firstResolvedDate = new Date(
                '2026-12-05T15:10:00Z',
            );

            const resolvedIncident = makeIncident({
                status: IncidentStatus.RESOLVED,
                resolvedAt: firstResolvedDate,
            });

            repository.findOne
                .mockResolvedValueOnce(incident)
                .mockResolvedValueOnce(resolvedIncident);

            // Ilk istek kaydi zaten cozumlemis.
            queryBuilder.execute.mockResolvedValueOnce({
                affected: 0,
            });

            const result = await service.updateStatus(
                'incident-123',
                {
                    status: IncidentStatus.RESOLVED,
                },
            );

            expect(result.status).toBe(IncidentStatus.RESOLVED);
            expect(result.resolvedAt).toEqual(firstResolvedDate);

            expect(queryBuilder.execute).toHaveBeenCalledTimes(1);
            expect(repository.save).not.toHaveBeenCalled();
        });
    });
    describe('processMonitoringAlert - firing', () => {

        it('yeni firing alarmı open incident oluşturmalı', async () => {
            const dto = makeMonitoringAlert();

            const incident = makeIncident({
                title: dto.title,
                description: dto.description,
                source: IncidentSource.MONITORING,
                sourceService: dto.sourceService,
                severity: dto.severity,
                alertName: dto.alertName,
                alertFingerprint: dto.fingerprint,
                alertStartsAt: new Date(dto.startsAt),
                errorCode: dto.alertName,
            });

            // Daha once bu alarma ait kayit bulunmuyor.
            repository.findOne.mockResolvedValue(null);
            repository.create.mockReturnValue(incident);
            repository.save.mockResolvedValue(incident);

            const result = await service.processMonitoringAlert(dto);

            expect(result.status).toBe(IncidentStatus.OPEN);
            expect(result.source).toBe(IncidentSource.MONITORING);
            expect(result.resolvedAt).toBeNull();

            expect(repository.create).toHaveBeenCalledWith({
                title: dto.title,
                description: dto.description,
                sourceService: dto.sourceService,
                source: IncidentSource.MONITORING,
                severity: dto.severity,
                status: IncidentStatus.OPEN,
                errorCode: dto.alertName,
                eventId: null,
                resolvedAt: null,
                alertName: dto.alertName,
                alertFingerprint: dto.fingerprint,
                alertStartsAt: new Date(dto.startsAt),
            });

            expect(repository.save).toHaveBeenCalledTimes(1);
            expect(dataSource.transaction).toHaveBeenCalledTimes(1);

            expect(notificationsService.createDeliveries)
                .toHaveBeenCalledTimes(1);

            expect(notificationsService.createDeliveries)
                .toHaveBeenCalledWith(
                    incident,
                    NotificationEventType.OPENED,
                    entityManager,
                );
        });

        it('aynı firing alarmı tekrar gelirse mevcut incident dönmeli', async () => {
            const dto = makeMonitoringAlert();

            const existingIncident = makeIncident({
                source: IncidentSource.MONITORING,
                alertFingerprint: dto.fingerprint,
                alertStartsAt: new Date(dto.startsAt),
            });

            repository.findOne.mockResolvedValue(existingIncident);

            const result = await service.processMonitoringAlert(dto);

            expect(result).toEqual(existingIncident);

            expect(repository.findOne).toHaveBeenCalledWith({
                where: {
                    alertFingerprint: dto.fingerprint,
                    alertStartsAt: new Date(dto.startsAt),
                },
            });

            expect(repository.create).not.toHaveBeenCalled();
            expect(repository.save).not.toHaveBeenCalled();
            expect(notificationsService.createDeliveries)
                .not.toHaveBeenCalled();

            expect(dataSource.transaction)
                .not.toHaveBeenCalled();
        });

        it('resolved incident firing bildirimiyle yeniden açılmamalı', async () => {
            const dto = makeMonitoringAlert();

            const resolvedDate = new Date(
                '2026-12-05T15:10:00Z',
            );

            const existingIncident = makeIncident({
                source: IncidentSource.MONITORING,
                status: IncidentStatus.RESOLVED,
                alertFingerprint: dto.fingerprint,
                alertStartsAt: new Date(dto.startsAt),
                resolvedAt: resolvedDate,
            });

            repository.findOne.mockResolvedValue(existingIncident);

            const result = await service.processMonitoringAlert(dto);

            expect(result.status).toBe(IncidentStatus.RESOLVED);
            expect(result.resolvedAt).toEqual(resolvedDate);

            expect(repository.create).not.toHaveBeenCalled();
            expect(repository.save).not.toHaveBeenCalled();
        });

        it('eşzamanlı firing bildirimlerinde mevcut incident dönmeli', async () => {
            const dto = makeMonitoringAlert();

            const incident = makeIncident({
                source: IncidentSource.MONITORING,
                alertFingerprint: dto.fingerprint,
                alertStartsAt: new Date(dto.startsAt),
            });

            // Ilk okumada kayit yok, ikinci okumada diger istegin kaydi var.
            repository.findOne
                .mockResolvedValueOnce(null)
                .mockResolvedValueOnce(incident);

            repository.create.mockReturnValue(incident);

            const duplicateError = new QueryFailedError(
                'INSERT INTO incidents',
                [],
                Object.assign(new Error('Duplicate key'), {
                    code: '23505',
                    constraint: 'uq_incidents_alert_occurrence',
                }),
            );

            repository.save.mockRejectedValueOnce(duplicateError);

            const result = await service.processMonitoringAlert(dto);

            expect(result).toEqual(incident);
            expect(repository.findOne).toHaveBeenCalledTimes(2);
            expect(repository.save).toHaveBeenCalledTimes(1);
        });

        it('beklenmeyen veritabanı hatası yeniden fırlatılmalı', async () => {
            const dto = makeMonitoringAlert();
            const incident = makeIncident();

            repository.findOne.mockResolvedValue(null);
            repository.create.mockReturnValue(incident);

            const databaseError = new Error(
                'Database connection failed',
            );

            repository.save.mockRejectedValue(databaseError);

            await expect(
                service.processMonitoringAlert(dto),
            ).rejects.toThrow(databaseError);

            expect(repository.findOne).toHaveBeenCalledTimes(1);
        });
    });
    describe('processMonitoringAlert - resolved', () => {

        const makeResolvedAlert = (
            overrides: Partial<MonitoringAlertDto> = {},
        ): MonitoringAlertDto =>
            makeMonitoringAlert({
                status: MonitoringAlertStatus.RESOLVED,
                endsAt: '2026-12-05T15:10:00Z',
                ...overrides,
            });

        it('open incident resolved durumuna geçmeli', async () => {
            const dto = makeResolvedAlert();
            const endsAt = new Date(dto.endsAt!);

            const incident = makeIncident({
                source: IncidentSource.MONITORING,
                status: IncidentStatus.OPEN,
            });

            const resolvedIncident = makeIncident({
                source: IncidentSource.MONITORING,
                status: IncidentStatus.RESOLVED,
                resolvedAt: endsAt,
            });

            repository.findOne
                .mockResolvedValueOnce(incident)
                .mockResolvedValueOnce(resolvedIncident);

            const result = await service.processMonitoringAlert(dto);

            expect(result.status).toBe(IncidentStatus.RESOLVED);
            expect(result.resolvedAt).toEqual(endsAt);

            expect(queryBuilder.set).toHaveBeenCalledWith({
                status: IncidentStatus.RESOLVED,
                resolvedAt: endsAt,
            });

            expect(queryBuilder.andWhere).toHaveBeenCalledWith(
                'status != :status',
                { status: IncidentStatus.RESOLVED },
            );

            expect(queryBuilder.execute).toHaveBeenCalledTimes(1);
            expect(repository.save).not.toHaveBeenCalled();
            expect(dataSource.transaction).toHaveBeenCalledTimes(1);

            expect(notificationsService.createDeliveries)
                .toHaveBeenCalledTimes(1);

            expect(notificationsService.createDeliveries)
                .toHaveBeenCalledWith(
                    resolvedIncident,
                    NotificationEventType.RESOLVED,
                    entityManager,
                );
        });

        it('investigating incident resolved durumuna geçmeli', async () => {
            const dto = makeResolvedAlert();

            const incident = makeIncident({
                source: IncidentSource.MONITORING,
                status: IncidentStatus.INVESTIGATING,
            });

            const resolvedIncident = makeIncident({
                source: IncidentSource.MONITORING,
                status: IncidentStatus.RESOLVED,
                resolvedAt: new Date(dto.endsAt!),
            });

            repository.findOne
                .mockResolvedValueOnce(incident)
                .mockResolvedValueOnce(resolvedIncident);

            const result = await service.processMonitoringAlert(dto);

            expect(result.status).toBe(IncidentStatus.RESOLVED);
            expect(result.resolvedAt).toEqual(new Date(dto.endsAt!));

            expect(queryBuilder.execute).toHaveBeenCalledTimes(1);
        });

        it('tekrarlanan resolved bildirimi çözülme tarihini değiştirmemeli', async () => {
            const firstResolvedDate = new Date(
                '2026-12-05T15:10:00Z',
            );

            const dto = makeResolvedAlert({
                endsAt: '2026-12-05T15:20:00Z',
            });

            const incident = makeIncident({
                source: IncidentSource.MONITORING,
                status: IncidentStatus.RESOLVED,
                resolvedAt: firstResolvedDate,
            });

            repository.findOne.mockResolvedValue(incident);

            const result = await service.processMonitoringAlert(dto);

            expect(result.resolvedAt).toEqual(firstResolvedDate);
            expect(result.status).toBe(IncidentStatus.RESOLVED);

            // Cozumlenmis kayit tekrar guncellenmemeli.
            expect(repository.createQueryBuilder)
                .not.toHaveBeenCalled();

            expect(repository.save).not.toHaveBeenCalled();
            expect(notificationsService.createDeliveries)
                .not.toHaveBeenCalled();

            expect(dataSource.transaction)
                .not.toHaveBeenCalled();
        });

        it('firing öncesinde resolved gelirse resolved incident oluşturmalı', async () => {
            const dto = makeResolvedAlert();

            const incident = makeIncident({
                source: IncidentSource.MONITORING,
                status: IncidentStatus.RESOLVED,
                resolvedAt: new Date(dto.endsAt!),
                alertName: dto.alertName,
                alertFingerprint: dto.fingerprint,
                alertStartsAt: new Date(dto.startsAt),
            });

            repository.findOne.mockResolvedValue(null);
            repository.create.mockReturnValue(incident);
            repository.save.mockResolvedValue(incident);

            const result = await service.processMonitoringAlert(dto);

            expect(result.status).toBe(IncidentStatus.RESOLVED);
            expect(result.resolvedAt).toEqual(new Date(dto.endsAt!));

            expect(repository.create).toHaveBeenCalledWith({
                title: dto.title,
                description: dto.description,
                sourceService: dto.sourceService,
                source: IncidentSource.MONITORING,
                severity: dto.severity,
                status: IncidentStatus.RESOLVED,
                errorCode: dto.alertName,
                eventId: null,
                resolvedAt: new Date(dto.endsAt!),
                alertName: dto.alertName,
                alertFingerprint: dto.fingerprint,
                alertStartsAt: new Date(dto.startsAt),
            });

            expect(repository.save).toHaveBeenCalledTimes(1);
            expect(notificationsService.createDeliveries)
                .toHaveBeenCalledTimes(1);

            expect(notificationsService.createDeliveries)
                .toHaveBeenCalledWith(
                    incident,
                    NotificationEventType.RESOLVED,
                    entityManager,
                );
        });

        it('eşzamanlı resolved bildirimlerinde ilk çözülme tarihi korunmalı', async () => {
            const dto = makeResolvedAlert({
                endsAt: '2026-12-05T15:20:00Z',
            });

            const incident = makeIncident({
                source: IncidentSource.MONITORING,
                status: IncidentStatus.OPEN,
            });

            const firstResolvedDate = new Date(
                '2026-12-05T15:10:00Z',
            );

            const resolvedIncident = makeIncident({
                source: IncidentSource.MONITORING,
                status: IncidentStatus.RESOLVED,
                resolvedAt: firstResolvedDate,
            });

            repository.findOne
                .mockResolvedValueOnce(incident)
                .mockResolvedValueOnce(resolvedIncident);

            // Diger istek kaydi daha once cozumlemis.
            queryBuilder.execute.mockResolvedValueOnce({
                affected: 0,
            });

            const result = await service.processMonitoringAlert(dto);

            expect(result.status).toBe(IncidentStatus.RESOLVED);
            expect(result.resolvedAt).toEqual(firstResolvedDate);

            expect(queryBuilder.execute).toHaveBeenCalledTimes(1);
            expect(repository.save).not.toHaveBeenCalled();
            expect(notificationsService.createDeliveries)
                .not.toHaveBeenCalled();
        });

        it('eşzamanlı firing kaydı oluşursa mevcut incident çözümlenmeli', async () => {
            const dto = makeResolvedAlert();

            const existingIncident = makeIncident({
                source: IncidentSource.MONITORING,
                status: IncidentStatus.OPEN,
                alertFingerprint: dto.fingerprint,
                alertStartsAt: new Date(dto.startsAt),
            });

            const resolvedIncident = makeIncident({
                ...existingIncident,
                status: IncidentStatus.RESOLVED,
                resolvedAt: new Date(dto.endsAt!),
            });

            repository.findOne
                .mockResolvedValueOnce(null)
                .mockResolvedValueOnce(existingIncident)
                .mockResolvedValueOnce(resolvedIncident);

            repository.create.mockReturnValue(resolvedIncident);

            const duplicateError = new QueryFailedError(
                'INSERT INTO incidents',
                [],
                Object.assign(new Error('Duplicate key'), {
                    code: '23505',
                    constraint: 'uq_incidents_alert_occurrence',
                }),
            );

            repository.save.mockRejectedValueOnce(duplicateError);

            const result = await service.processMonitoringAlert(dto);

            expect(result.status).toBe(IncidentStatus.RESOLVED);
            expect(result.resolvedAt).toEqual(new Date(dto.endsAt!));

            expect(repository.findOne).toHaveBeenCalledTimes(3);
            expect(queryBuilder.execute).toHaveBeenCalledTimes(1);
            expect(repository.save).toHaveBeenCalledTimes(1);
        });

        it('endsAt gönderilmezse BadRequestException dönmeli', async () => {
            const dto = makeResolvedAlert({
                endsAt: undefined,
            });

            await expect(
                service.processMonitoringAlert(dto),
            ).rejects.toThrow(BadRequestException);

            expect(repository.findOne).not.toHaveBeenCalled();
            expect(repository.save).not.toHaveBeenCalled();
        });

        it('endsAt startsAt değerinden önceyse hata dönmeli', async () => {
            const dto = makeResolvedAlert({
                startsAt: '2026-12-05T15:00:00Z',
                endsAt: '2026-12-05T14:50:00Z',
            });

            await expect(
                service.processMonitoringAlert(dto),
            ).rejects.toThrow(BadRequestException);

            expect(repository.findOne).not.toHaveBeenCalled();
        });

        it('geçersiz startsAt değeri reddedilmeli', async () => {
            const dto = makeResolvedAlert({
                startsAt: 'invalid-date',
            });

            await expect(
                service.processMonitoringAlert(dto),
            ).rejects.toThrow(BadRequestException);

            expect(repository.findOne).not.toHaveBeenCalled();
        });

        it('geçersiz endsAt değeri reddedilmeli', async () => {
            const dto = makeResolvedAlert({
                endsAt: 'invalid-date',
            });

            await expect(
                service.processMonitoringAlert(dto),
            ).rejects.toThrow(BadRequestException);

            expect(repository.findOne).not.toHaveBeenCalled();
        });
    });
    describe('create - source and idempotency', () => {

        const eventId = '550e8400-e29b-41d4-a716-446655440099';

        const makeApplicationDto = () => ({
            title: 'Payment Error',
            description: 'Payment processing failed.',
            sourceService: 'payment-service',
            severity: IncidentSeverity.HIGH,
            eventId,
        });

        it('manuel incident eventId kullanamamalı', async () => {
            const dto = makeApplicationDto();

            const incident = makeIncident({
                source: IncidentSource.MANUAL,
                eventId: null,
            });

            repository.create.mockReturnValue(incident);
            repository.save.mockResolvedValue(incident);

            const result = await service.create(
                dto,
                IncidentSource.MANUAL,
            );

            expect(result.source).toBe(IncidentSource.MANUAL);
            expect(result.eventId).toBeNull();

            expect(repository.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    source: IncidentSource.MANUAL,
                    eventId: null,
                }),
            );

            // Manuel kayit icin eventId sorgusu yapilmamali.
            expect(repository.findOne).not.toHaveBeenCalled();
        });

        it('application incident eventId olmadan oluşturulamamalı', async () => {
            const dto = {
                title: 'Payment Error',
                description: 'Payment processing failed.',
                sourceService: 'payment-service',
                severity: IncidentSeverity.HIGH,
            };

            await expect(
                service.create(dto, IncidentSource.APPLICATION),
            ).rejects.toThrow(BadRequestException);

            expect(repository.findOne).not.toHaveBeenCalled();
            expect(repository.create).not.toHaveBeenCalled();
            expect(repository.save).not.toHaveBeenCalled();
        });

        it('application incident doğru kaynakla oluşturulmalı', async () => {
            const dto = makeApplicationDto();

            const incident = makeIncident({
                source: IncidentSource.APPLICATION,
                eventId,
            });

            repository.findOne.mockResolvedValue(null);
            repository.create.mockReturnValue(incident);
            repository.save.mockResolvedValue(incident);

            const result = await service.create(
                dto,
                IncidentSource.APPLICATION,
            );

            expect(result.source).toBe(
                IncidentSource.APPLICATION,
            );

            expect(result.eventId).toBe(eventId);

            expect(repository.findOne).toHaveBeenCalledWith({
                where: { eventId },
            });

            expect(repository.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    source: IncidentSource.APPLICATION,
                    eventId,
                    alertName: null,
                    alertFingerprint: null,
                    alertStartsAt: null,
                }),
            );

            expect(repository.save).toHaveBeenCalledTimes(1);
        });

        it('eşzamanlı eventId çakışmasında mevcut incident dönmeli', async () => {
            const dto = makeApplicationDto();

            const existingIncident = makeIncident({
                source: IncidentSource.APPLICATION,
                eventId,
            });

            // Diger istek ayni eventId ile kayit olusturmus.
            repository.findOne
                .mockResolvedValueOnce(null)
                .mockResolvedValueOnce(existingIncident);

            repository.create.mockReturnValue(existingIncident);

            const duplicateError = new QueryFailedError(
                'INSERT INTO incidents',
                [],
                Object.assign(new Error('Duplicate key'), {
                    code: '23505',
                    constraint: 'uq_incidents_event_id',
                }),
            );

            repository.save.mockRejectedValueOnce(duplicateError);

            const result = await service.create(
                dto,
                IncidentSource.APPLICATION,
            );

            expect(result).toEqual(existingIncident);
            expect(repository.findOne).toHaveBeenCalledTimes(2);
            expect(repository.save).toHaveBeenCalledTimes(1);
        });

        it('farklı unique constraint hatası gizlenmemeli', async () => {
            const dto = makeApplicationDto();

            repository.findOne.mockResolvedValue(null);
            repository.create.mockReturnValue(makeIncident());

            const duplicateError = new QueryFailedError(
                'INSERT INTO incidents',
                [],
                Object.assign(new Error('Duplicate key'), {
                    code: '23505',
                    constraint: 'another_unique_constraint',
                }),
            );

            repository.save.mockRejectedValueOnce(duplicateError);

            // Yalnizca eventId constraint hatasi yonetilmeli.
            await expect(
                service.create(dto, IncidentSource.APPLICATION),
            ).rejects.toBe(duplicateError);

            expect(repository.findOne).toHaveBeenCalledTimes(1);
        });

        it('beklenmeyen veritabanı hatası gizlenmemeli', async () => {
            const dto = makeApplicationDto();

            repository.findOne.mockResolvedValue(null);
            repository.create.mockReturnValue(makeIncident());

            const databaseError = new Error(
                'Database connection failed',
            );

            repository.save.mockRejectedValueOnce(databaseError);

            await expect(
                service.create(dto, IncidentSource.APPLICATION),
            ).rejects.toBe(databaseError);

            expect(repository.findOne).toHaveBeenCalledTimes(1);
        });
    });

    describe('notification transaction integration', () => {

        it('manuel çözüm işleminde monitoring bildirimi oluşturmalı', async () => {
            const incident = makeIncident({
                source: IncidentSource.MONITORING,
                status: IncidentStatus.OPEN,
            });

            const resolvedIncident = makeIncident({
                ...incident,
                status: IncidentStatus.RESOLVED,
                resolvedAt: new Date(),
            });

            repository.findOne
                .mockResolvedValueOnce(incident)
                .mockResolvedValueOnce(resolvedIncident);

            const result = await service.updateStatus(
                incident.id,
                {
                    status: IncidentStatus.RESOLVED,
                },
            );

            expect(result.status).toBe(IncidentStatus.RESOLVED);

            expect(dataSource.transaction)
                .toHaveBeenCalledTimes(1);

            expect(notificationsService.createDeliveries)
                .toHaveBeenCalledTimes(1);

            expect(notificationsService.createDeliveries)
                .toHaveBeenCalledWith(
                    resolvedIncident,
                    NotificationEventType.RESOLVED,
                    entityManager,
                );
        });

        it('manual kaynaklı incident çözümlendiğinde bildirim oluşturmamalı', async () => {
            const incident = makeIncident({
                source: IncidentSource.MANUAL,
            });

            const resolvedIncident = makeIncident({
                ...incident,
                status: IncidentStatus.RESOLVED,
                resolvedAt: new Date(),
            });

            repository.findOne
                .mockResolvedValueOnce(incident)
                .mockResolvedValueOnce(resolvedIncident);

            await service.updateStatus(incident.id, {
                status: IncidentStatus.RESOLVED,
            });

            expect(notificationsService.createDeliveries)
                .not.toHaveBeenCalled();
        });

        it('investigating durumuna geçildiğinde bildirim oluşturmamalı', async () => {
            const incident = makeIncident({
                source: IncidentSource.MONITORING,
            });

            const updatedIncident = makeIncident({
                ...incident,
                status: IncidentStatus.INVESTIGATING,
            });

            repository.findOne
                .mockResolvedValueOnce(incident)
                .mockResolvedValueOnce(updatedIncident);

            await service.updateStatus(incident.id, {
                status: IncidentStatus.INVESTIGATING,
            });

            expect(notificationsService.createDeliveries)
                .not.toHaveBeenCalled();
        });

        it('bildirim oluşturma hatası transaction dışına iletilmeli', async () => {
            const dto = makeMonitoringAlert();

            const incident = makeIncident({
                source: IncidentSource.MONITORING,
            });

            repository.findOne.mockResolvedValue(null);
            repository.create.mockReturnValue(incident);
            repository.save.mockResolvedValue(incident);

            const notificationError = new Error(
                'Notification creation failed',
            );

            // Bildirim oluşturulurken hata meydana gelsin.
            notificationsService.createDeliveries
                .mockRejectedValueOnce(notificationError);

            await expect(
                service.processMonitoringAlert(dto),
            ).rejects.toBe(notificationError);

            expect(dataSource.transaction)
                .toHaveBeenCalledTimes(1);

            expect(repository.save)
                .toHaveBeenCalledTimes(1);

            expect(notificationsService.createDeliveries)
                .toHaveBeenCalledWith(
                    incident,
                    NotificationEventType.OPENED,
                    entityManager,
                );
        });

        it('resolveMonitoringIncident ve updateStatus sonrası kayıt bulunamazsa NotFoundException fırlatmalı, beklenmeyen createResolvedIncident hatası iletilmeli', async () => {
            const openIncident = makeIncident({
                source: IncidentSource.MONITORING,
                status: IncidentStatus.OPEN,
            });
            repository.findOne
                .mockResolvedValueOnce(openIncident)
                .mockResolvedValueOnce(null);

            await expect(
                service.processMonitoringAlert(
                    makeMonitoringAlert({
                        status: MonitoringAlertStatus.RESOLVED,
                        endsAt: '2026-12-05T15:10:00Z',
                    }),
                ),
            ).rejects.toThrow(NotFoundException);

            // updateStatus transaction içinde kayıt bulunamazsa NotFoundException fırlatmalı.
            repository.findOne
                .mockResolvedValueOnce(openIncident)
                .mockResolvedValueOnce(null);

            await expect(
                service.updateStatus(openIncident.id, {
                    status: IncidentStatus.RESOLVED,
                }),
            ).rejects.toThrow(NotFoundException);

            // createResolvedIncident beklenmeyen DB hatasını iletmeli.
            repository.findOne.mockResolvedValueOnce(null);
            repository.create.mockReturnValue(openIncident);
            const unexpectedError = new Error('Unexpected save error');
            repository.save.mockRejectedValueOnce(unexpectedError);

            await expect(
                service.processMonitoringAlert(
                    makeMonitoringAlert({
                        status: MonitoringAlertStatus.RESOLVED,
                        endsAt: '2026-12-05T15:10:00Z',
                    }),
                ),
            ).rejects.toBe(unexpectedError);
        });

        it('aynı fingerprint fakat farklı startsAt ile gelen yeni kesinti için yeni incident oluşturmalı', async () => {
            const newOutageDto = makeMonitoringAlert({
                status: MonitoringAlertStatus.FIRING,
                startsAt: '2026-12-05T16:00:00Z',
            });
            const newIncident = makeIncident({
                id: 'inc-new-outage',
                source: IncidentSource.MONITORING,
                status: IncidentStatus.OPEN,
                alertFingerprint: newOutageDto.fingerprint,
                alertStartsAt: new Date(newOutageDto.startsAt),
            });

            repository.findOne.mockResolvedValueOnce(null);
            repository.create.mockReturnValueOnce(newIncident);
            repository.save.mockResolvedValueOnce(newIncident);

            const result = await service.processMonitoringAlert(newOutageDto);

            expect(result.id).toBe('inc-new-outage');
            expect(result.status).toBe(IncidentStatus.OPEN);
            expect(repository.save).toHaveBeenCalledTimes(1);
            expect(notificationsService.createDeliveries).toHaveBeenCalledWith(
                newIncident,
                NotificationEventType.OPENED,
                entityManager,
            );
        });

        it('aynı yaşam döngüsünde çözülmeden sonra gelen geç firing alarmı incidenti yeniden açmamalı', async () => {
            const lateFiringDto = makeMonitoringAlert({
                status: MonitoringAlertStatus.FIRING,
                startsAt: '2026-12-05T15:00:00Z',
            });
            const alreadyResolved = makeIncident({
                source: IncidentSource.MONITORING,
                status: IncidentStatus.RESOLVED,
                resolvedAt: new Date('2026-12-05T15:10:00Z'),
                alertFingerprint: lateFiringDto.fingerprint,
                alertStartsAt: new Date(lateFiringDto.startsAt),
            });

            repository.findOne.mockResolvedValueOnce(alreadyResolved);

            const result = await service.processMonitoringAlert(lateFiringDto);

            expect(result.status).toBe(IncidentStatus.RESOLVED);
            expect(repository.save).not.toHaveBeenCalled();
            expect(notificationsService.createDeliveries).not.toHaveBeenCalled();
        });
    });
});