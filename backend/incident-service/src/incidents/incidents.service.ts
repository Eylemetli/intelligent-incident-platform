import {
    Injectable,
    NotFoundException,
    ConflictException,
    BadRequestException,
} from '@nestjs/common';

import { InjectRepository } from '@nestjs/typeorm';

import {
    Incident,
    IncidentStatus,
    IncidentSeverity,
    IncidentSource,
} from './entities/incident.entity';

import { CreateIncidentDto } from './dto/create-incident.dto';
import { UpdateIncidentStatusDto } from './dto/update-incident-status.dto';
import { QueryFailedError, Repository } from 'typeorm';
import { MonitoringAlertDto } from './dto/monitoring-alert.dto';
import { MonitoringAlertStatus } from './enums/monitoring-alert-status.enum';
import { CreateInternalIncidentDto } from './dto/create-internal-incident.dto';

@Injectable()
export class IncidentsService {
    constructor(
        @InjectRepository(Incident)
        private readonly incidentRepository: Repository<Incident>,
    ) { }

    // 1. Yeni incident oluştur
    async create(
        dto: CreateIncidentDto | CreateInternalIncidentDto,
        source: IncidentSource.MANUAL | IncidentSource.APPLICATION =
            IncidentSource.MANUAL,
    ): Promise<Incident> {

        // EventId yalnizca application kaynakli kayitlarda kullanilir.
        const eventId =
            source === IncidentSource.APPLICATION && 'eventId' in dto
                ? dto.eventId
                : null;

        if (source === IncidentSource.APPLICATION && !eventId) {
            throw new BadRequestException(
                'Application incident için eventId zorunludur',
            );
        }

        if (eventId) {
            const existingIncident = await this.incidentRepository.findOne({
                where: { eventId },
            });

            if (existingIncident) {
                return existingIncident;
            }
        }

        const incident = this.incidentRepository.create({
            title: dto.title,
            description: dto.description,
            sourceService: dto.sourceService,
            source,
            severity: dto.severity ?? IncidentSeverity.MEDIUM,
            status: IncidentStatus.OPEN,
            errorCode: dto.errorCode ?? null,
            eventId,
            resolvedAt: null,
            alertName: null,
            alertFingerprint: null,
            alertStartsAt: null,
        });

        try {
            return await this.incidentRepository.save(incident);
        } catch (error: unknown) {

            // Yalnizca eventId unique index ihlalini yonet.
            if (
                eventId &&
                error instanceof QueryFailedError &&
                (error.driverError as {
                    code?: string;
                    constraint?: string;
                })?.code === '23505' &&
                (error.driverError as {
                    constraint?: string;
                })?.constraint === 'uq_incidents_event_id'
            ) {
                const existingIncident =
                    await this.incidentRepository.findOne({
                        where: { eventId },
                    });

                if (existingIncident) {
                    return existingIncident;
                }
            }

            throw error;
        }
    }

    async processMonitoringAlert(
        dto: MonitoringAlertDto,
    ): Promise<Incident> {

        const startsAt = new Date(dto.startsAt);

        if (Number.isNaN(startsAt.getTime())) {
            throw new BadRequestException(
                'Geçersiz alarm başlangıç zamanı',
            );
        }

        // Cozum bildirimlerinde bitis zamanini kontrol et.
        if (dto.status === MonitoringAlertStatus.RESOLVED) {
            if (!dto.endsAt) {
                throw new BadRequestException(
                    'Alarm bitiş zamanı zorunludur',
                );
            }

            const endsAt = new Date(dto.endsAt);

            if (
                Number.isNaN(endsAt.getTime()) ||
                endsAt.getTime() < startsAt.getTime()
            ) {
                throw new BadRequestException(
                    'Alarm bitiş zamanı geçersiz',
                );
            }

            return this.handleResolvedAlert(dto, startsAt, endsAt);
        }

        return this.handleFiringAlert(dto, startsAt);
    }

    private async handleFiringAlert(
        dto: MonitoringAlertDto,
        startsAt: Date,
    ): Promise<Incident> {

        // Ayni alarm olusumu daha once kaydedilmis mi?
        const existingIncident = await this.incidentRepository.findOne({
            where: {
                alertFingerprint: dto.fingerprint,
                alertStartsAt: startsAt,
            },
        });

        if (existingIncident) {
            return existingIncident;
        }

        // Monitoring kaynakli yeni incident olustur.
        const incident = this.incidentRepository.create({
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
            alertStartsAt: startsAt,
        });

        try {
            return await this.incidentRepository.save(incident);
        } catch (error: unknown) {

            // Eszamanli alarm bildirimlerinde unique index ihlalini yakala.
            if (
                error instanceof QueryFailedError &&
                (error.driverError as {
                    code?: string;
                    constraint?: string;
                })?.code === '23505' &&
                (error.driverError as {
                    constraint?: string;
                })?.constraint === 'uq_incidents_alert_occurrence'
            ) {
                // Diger istegin olusturdugu incident kaydini getir.
                const existingIncident =
                    await this.incidentRepository.findOne({
                        where: {
                            alertFingerprint: dto.fingerprint,
                            alertStartsAt: startsAt,
                        },
                    });

                if (existingIncident) {
                    return existingIncident;
                }
            }

            // Beklenmeyen veritabani hatalarini gizleme.
            throw error;
        }
    }

    private async handleResolvedAlert(
        dto: MonitoringAlertDto,
        startsAt: Date,
        endsAt: Date,
    ): Promise<Incident> {

        const incident = await this.incidentRepository.findOne({
            where: {
                source: IncidentSource.MONITORING,
                alertFingerprint: dto.fingerprint,
                alertStartsAt: startsAt,
            },
        });

        // Firing bildirimi henuz gelmemis olabilir.
        if (!incident) {
            return this.createResolvedIncident(
                dto,
                startsAt,
                endsAt,
            );
        }

        return this.resolveMonitoringIncident(incident, endsAt);
    }

    private async resolveMonitoringIncident(
        incident: Incident,
        endsAt: Date,
    ): Promise<Incident> {

        // Ilk cozumlenme zamanini koru.
        if (incident.status === IncidentStatus.RESOLVED) {
            return incident;
        }

        // Atomik guncelleme ile eszamanli istekleri yonet.
        await this.incidentRepository
            .createQueryBuilder()
            .update(Incident)
            .set({
                status: IncidentStatus.RESOLVED,
                resolvedAt: endsAt,
            })
            .where('id = :id', {
                id: incident.id,
            })
            .andWhere('status != :status', {
                status: IncidentStatus.RESOLVED,
            })
            .execute();

        return this.findOne(incident.id);
    }

    private async createResolvedIncident(
        dto: MonitoringAlertDto,
        startsAt: Date,
        endsAt: Date,
    ): Promise<Incident> {

        // Firing bildirimi ulasmadan gelen resolved alarmi kaydet.
        const incident = this.incidentRepository.create({
            title: dto.title,
            description: dto.description,
            sourceService: dto.sourceService,
            source: IncidentSource.MONITORING,
            severity: dto.severity,
            status: IncidentStatus.RESOLVED,
            errorCode: dto.alertName,
            eventId: null,
            resolvedAt: endsAt,
            alertName: dto.alertName,
            alertFingerprint: dto.fingerprint,
            alertStartsAt: startsAt,
        });

        try {
            return await this.incidentRepository.save(incident);
        } catch (error: unknown) {
            // Eszamanli firing veya resolved bildirimi kayit olusturmus olabilir.
            if (
                error instanceof QueryFailedError &&
                (error.driverError as {
                    code?: string;
                    constraint?: string;
                })?.code === '23505' &&
                (error.driverError as {
                    constraint?: string;
                })?.constraint === 'uq_incidents_alert_occurrence'
            ) {
                const existingIncident =
                    await this.incidentRepository.findOne({
                        where: {
                            source: IncidentSource.MONITORING,
                            alertFingerprint: dto.fingerprint,
                            alertStartsAt: startsAt,
                        },
                    });

                if (existingIncident) {
                    return this.resolveMonitoringIncident(
                        existingIncident,
                        endsAt,
                    );
                }
            }

            throw error;
        }
    }

    // 2. Tüm incident kayıtlarını listele
    async findAll(): Promise<Incident[]> {
        return this.incidentRepository.find({
            order: {
                createdAt: 'DESC',
            },
        });
    }

    // 3. ID ile incident getir
    async findOne(id: string): Promise<Incident> {
        const incident = await this.incidentRepository.findOne({
            where: { id },
        });

        if (!incident) {
            throw new NotFoundException('Incident bulunamadı');
        }

        return incident;
    }

    // 4. Incident durumunu güncelle
    async updateStatus(
        id: string,
        dto: UpdateIncidentStatusDto,
    ): Promise<Incident> {
        const incident = await this.findOne(id);

        // Cozumlenmis incident yeniden acilamaz.
        if (incident.status === IncidentStatus.RESOLVED) {
            if (dto.status !== IncidentStatus.RESOLVED) {
                throw new ConflictException(
                    'Çözümlenmiş incident yeniden açılamaz',
                );
            }

            // Mevcut cozum tarihini koru.
            return incident;
        }

        // Yalnizca cozumlenmemis kayitlari atomik olarak guncelle.
        await this.incidentRepository
            .createQueryBuilder()
            .update(Incident)
            .set({
                status: dto.status,
                resolvedAt:
                    dto.status === IncidentStatus.RESOLVED
                        ? new Date()
                        : null,
            })
            .where('id = :id', { id })
            .andWhere('status != :status', {
                status: IncidentStatus.RESOLVED,
            })
            .execute();

        // Veritabanindaki guncel durumu al.
        const updatedIncident = await this.findOne(id);

        // Eszamanli bir istek incident'i cozumlemis olabilir.
        if (
            updatedIncident.status === IncidentStatus.RESOLVED &&
            dto.status !== IncidentStatus.RESOLVED
        ) {
            throw new ConflictException(
                'Çözümlenmiş incident yeniden açılamaz',
            );
        }

        return updatedIncident;
    }
}