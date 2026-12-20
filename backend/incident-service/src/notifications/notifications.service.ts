import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
    DataSource,
    EntityManager,
    Repository,
    LessThanOrEqual,
    MoreThan,
    In,
} from 'typeorm';
import { randomUUID } from 'node:crypto';

import { NotificationDelivery } from './entities/notification-delivery.entity';
import { NotificationEventType } from './enums/notification-event-type.enum';
import { NotificationChannel } from './enums/notification-channel.enum';
import { NotificationStatus } from './enums/notification-status.enum';

import { Incident } from '../incidents/entities/incident.entity';
import { IncidentStatus } from '../incidents/entities/incident.entity';
import { NotificationClaimResponseDto } from './dto/notification-claim-response.dto';

@Injectable()
export class NotificationsService {
    private readonly MAX_ATTEMPTS = 5;
    private readonly BATCH_SIZE = 5;
    private readonly LOCK_TIMEOUT_MS = 60_000;
    private readonly BASE_RETRY_DELAY_MS = 10_000;
    private readonly MAX_RETRY_DELAY_MS = 300_000;
    constructor(
        @InjectRepository(NotificationDelivery)
        private readonly notificationRepository: Repository<NotificationDelivery>,

        private readonly dataSource: DataSource,
    ) { }

    // Severity değerine göre bildirim kanallarını belirler.
    private getChannels(severity: string): NotificationChannel[] {
        switch (severity) {
            case 'medium':
                return [NotificationChannel.EMAIL];

            case 'high':
            case 'critical':
                return [
                    NotificationChannel.EMAIL,
                    NotificationChannel.TELEGRAM,
                ];

            default:
                return [];
        }
    }

    async createDeliveries(
        incident: Incident,
        eventType: NotificationEventType,
        manager?: EntityManager,
    ): Promise<NotificationDelivery[]> {
        const channels = this.getChannels(incident.severity);

        // LOW seviyesinde bildirim oluşturulmaz.
        if (channels.length === 0) {
            return [];
        }

        const repository = manager
            ? manager.getRepository(NotificationDelivery)
            : this.notificationRepository;

        const deliveries = channels.map((channel) => ({
            incidentId: incident.id,
            eventType,
            channel,
            status: NotificationStatus.PENDING,
            attempts: 0,
        }));

        // Aynı Incident, olay ve kanal için tekrar kayıt oluşturmaz.
        await repository
            .createQueryBuilder()
            .insert()
            .into(NotificationDelivery)
            .values(deliveries)
            .orIgnore()
            .execute();

        return repository.find({
            where: {
                incidentId: incident.id,
                eventType,
            },
        });
    }
    async claimDeliveries(): Promise<NotificationDelivery[]> {
        // Yeni kayıtları almadan önce süresi dolmuş kilitleri kurtar.
        await this.recoverExpiredLocks();

        const lockId = randomUUID();

        return this.dataSource.transaction(async (manager) => {
            const repository = manager.getRepository(NotificationDelivery);

            // Gönderim zamanı gelen ve deneme limiti aşılmamış kayıtları kilitle.
            const deliveries = await repository
                .createQueryBuilder('delivery')
                .where('delivery.status IN (:...statuses)', {
                    statuses: [
                        NotificationStatus.PENDING,
                        NotificationStatus.FAILED,
                    ],
                })
                .andWhere('delivery.nextAttemptAt <= CURRENT_TIMESTAMP')
                .andWhere('delivery.attempts < :maxAttempts', {
                    maxAttempts: this.MAX_ATTEMPTS,
                })
                // Açılış bildirimi tamamlanmadan aynı kanalın
                // çözüm bildiriminin alınmasını engelle
                .andWhere(
                    `(
    delivery.event_type <> :resolvedEvent
    OR NOT EXISTS (
      SELECT 1
      FROM notification_deliveries AS opened
      WHERE opened.incident_id = delivery.incident_id
        AND opened.channel = delivery.channel
        AND opened.event_type = :openedEvent
        AND (
          opened.status IN (:...blockingStatuses)
          OR (
            opened.status = :failedStatus
            AND opened.attempts < :maxAttempts
          )
        )
    )
  )`,
                    {
                        resolvedEvent: NotificationEventType.RESOLVED,
                        openedEvent: NotificationEventType.OPENED,
                        blockingStatuses: [
                            NotificationStatus.PENDING,
                            NotificationStatus.PROCESSING,
                        ],
                        failedStatus: NotificationStatus.FAILED,
                    },
                )
                .orderBy('delivery.nextAttemptAt', 'ASC')
                .addOrderBy('delivery.id', 'ASC')
                .take(this.BATCH_SIZE)
                .setLock('pessimistic_write')
                .setOnLocked('skip_locked')
                .getMany();

            if (deliveries.length === 0) {
                return [];
            }

            // Seçilen kayıtları gönderim için rezerve et.
            const lockedAt = new Date();

            for (const delivery of deliveries) {
                delivery.status = NotificationStatus.PROCESSING;
                delivery.lockedAt = lockedAt;
                delivery.lockedBy = lockId;
                delivery.attempts += 1;
            }

            return repository.save(deliveries);
        });
    }

    async claimDeliveriesForWorker(): Promise<NotificationClaimResponseDto[]> {

        const deliveries = await this.claimDeliveries();

        if (deliveries.length === 0) {
            return [];
        }

        const incidentIds = [
            ...new Set(deliveries.map(delivery => delivery.incidentId)),
        ];

        // Incident bilgilerini tek sorguda getir.
        const incidents = await this.dataSource
            .getRepository(Incident)
            .find({
                where: {
                    id: In(incidentIds),
                },
            });

        const incidentMap = new Map(
            incidents.map(incident => [incident.id, incident]),
        );

        return deliveries.map(delivery => {

            const incident = incidentMap.get(delivery.incidentId);

            if (!incident || !delivery.lockedBy) {
                throw new Error('Invalid notification delivery data');
            }

            const isResolved =
                delivery.eventType === NotificationEventType.RESOLVED;

            return {
                id: delivery.id,
                incidentId: delivery.incidentId,
                eventType: delivery.eventType,
                channel: delivery.channel,
                lockId: delivery.lockedBy,
                attempts: delivery.attempts,

                incident: {
                    id: incident.id,
                    title: incident.title,
                    description: incident.description,
                    sourceService: incident.sourceService,
                    severity: incident.severity,

                    // Bildirim türüne göre olayın durumunu belirle.
                    status: isResolved
                        ? IncidentStatus.RESOLVED
                        : IncidentStatus.OPEN,

                    alertName: incident.alertName,
                    alertStartsAt: incident.alertStartsAt,
                    createdAt: incident.createdAt,

                    resolvedAt: isResolved
                        ? incident.resolvedAt
                        : null,
                },
            };
        });
    }

    async markAsSent(
        id: string,
        lockId: string,
    ): Promise<boolean> {
        const expiredBefore = new Date(
            Date.now() - this.LOCK_TIMEOUT_MS,
        );

        const result = await this.notificationRepository.update(
            {
                id,
                status: NotificationStatus.PROCESSING,
                lockedBy: lockId,
                // Yalnızca geçerli kilit sahibi güncelleme yapabilir
                lockedAt: MoreThan(expiredBefore),
            },
            {
                status: NotificationStatus.SENT,
                sentAt: new Date(),
                lockedAt: null,
                lockedBy: null,
                lastError: null,
            },
        );

        return result.affected === 1;
    }
    private calculateRetryDelay(attempts: number): number {
        // Her başarısız denemede bekleme süresini iki katına çıkar.
        return Math.min(
            this.BASE_RETRY_DELAY_MS * Math.pow(2, attempts - 1),
            this.MAX_RETRY_DELAY_MS,
        );
    }
    async markAsFailed(
        id: string,
        lockId: string,
        errorMessage: string,
    ): Promise<boolean> {
        const expiredBefore = new Date(
            Date.now() - this.LOCK_TIMEOUT_MS,
        );

        const delivery = await this.notificationRepository.findOne({
            where: {
                id,
                status: NotificationStatus.PROCESSING,
                lockedBy: lockId,
                lockedAt: MoreThan(expiredBefore),
            },
        });

        if (!delivery) {
            return false;
        }

        const nextAttemptAt = new Date(
            Date.now() + this.calculateRetryDelay(delivery.attempts),
        );

        const result = await this.notificationRepository.update(
            {
                id,
                status: NotificationStatus.PROCESSING,
                lockedBy: lockId,

                // Güncelleme sırasında kilit süresini tekrar kontrol et
                lockedAt: MoreThan(
                    new Date(Date.now() - this.LOCK_TIMEOUT_MS),
                ),
            },
            {
                status: NotificationStatus.FAILED,
                lastError: errorMessage.slice(0, 1000),
                nextAttemptAt,
                lockedAt: null,
                lockedBy: null,
            },
        );

        return result.affected === 1;
    }
    async recoverExpiredLocks(): Promise<number> {
        const expiredBefore = new Date(
            Date.now() - this.LOCK_TIMEOUT_MS,
        );

        // Kilit süresi dolmuş PROCESSING kayıtlarını kurtar.
        const result = await this.notificationRepository.update(
            {
                status: NotificationStatus.PROCESSING,
                lockedAt: LessThanOrEqual(expiredBefore),
            },
            {
                status: NotificationStatus.FAILED,
                lockedAt: null,
                lockedBy: null,
                lastError: 'Notification processing lease expired.',
                nextAttemptAt: new Date(),
            },
        );

        return result.affected ?? 0;
    }
    async renewLease(
        id: string,
        lockId: string,
    ): Promise<boolean> {
        const expiredBefore = new Date(
            Date.now() - this.LOCK_TIMEOUT_MS,
        );

        // Yalnızca geçerli kilidin sahibi süreyi yenileyebilir.
        const result = await this.notificationRepository
            .createQueryBuilder()
            .update(NotificationDelivery)
            .set({
                lockedAt: new Date(),
            })
            .where('id = :id', { id })
            .andWhere('status = :status', {
                status: NotificationStatus.PROCESSING,
            })
            .andWhere('locked_by = :lockId', { lockId })
            .andWhere('locked_at > :expiredBefore', {
                expiredBefore,
            })
            .execute();

        return result.affected === 1;
    }

    private toPublicNotification(delivery: NotificationDelivery) {
        return {
            id: delivery.id,
            incidentId: delivery.incidentId,
            incident: delivery.incident
                ? {
                    id: delivery.incident.id,
                    title: delivery.incident.title,
                    sourceService: delivery.incident.sourceService,
                    severity: delivery.incident.severity,
                    status: delivery.incident.status,
                }
                : null,
            eventType: delivery.eventType,
            channel: delivery.channel,
            status: delivery.status,
            attempts: delivery.attempts,
            maxAttempts: this.MAX_ATTEMPTS,
            lastError: delivery.lastError
                ? delivery.lastError.slice(0, 300)
                : null,
            nextAttemptAt: delivery.nextAttemptAt ?? null,
            sentAt: delivery.sentAt ?? null,
            createdAt: delivery.createdAt,
            updatedAt: delivery.updatedAt,
        };
    }

    async findAllPublic() {
        const deliveries = await this.notificationRepository
            .createQueryBuilder('notification')
            .leftJoinAndSelect('notification.incident', 'incident')
            .orderBy('notification.createdAt', 'DESC')
            .addOrderBy('notification.id', 'DESC')
            .getMany();

        return deliveries.map((d) => this.toPublicNotification(d));
    }

    async findOnePublic(id: string) {
        const delivery = await this.notificationRepository
            .createQueryBuilder('notification')
            .leftJoinAndSelect('notification.incident', 'incident')
            .where('notification.id = :id', { id })
            .getOne();

        if (!delivery) {
            throw new NotFoundException('Bildirim kaydı bulunamadı');
        }

        return this.toPublicNotification(delivery);
    }
}