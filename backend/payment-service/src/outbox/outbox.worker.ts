
import { Injectable, Logger, Optional } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { firstValueFrom } from 'rxjs';
import { DataSource, Repository } from 'typeorm';
import { randomUUID } from 'crypto';
import { MetricsService } from '../metrics/metrics.service';

import {
    OutboxEvent,
    OutboxStatus,
} from './entities/outbox-event.entity';

import {
    IncidentClientService,
    CreateIncidentPayload,
} from '../incident-client/incident-client.service';

@Injectable()
export class OutboxWorker {
    private readonly logger = new Logger(OutboxWorker.name);
    private readonly workerId = randomUUID();
    private running = false;

    private readonly logContext = {
        sourceService: 'payment-service',
        component: 'outbox-worker',
        workerId: this.workerId,
    };

    constructor(
        @InjectRepository(OutboxEvent)
        private readonly outboxRepository: Repository<OutboxEvent>,
        private readonly incidentClient: IncidentClientService,
        private readonly dataSource: DataSource,
        private readonly metricsService: MetricsService,
        @Optional() private readonly httpService?: HttpService,
        @Optional() private readonly configService?: ConfigService,
    ) { }
    private async deliverOrderEvent(
        event: OutboxEvent,
        action: 'mark-paid' | 'release-payment',
        expectedStatus?: string,
    ): Promise<void> {
        if (!this.httpService || !this.configService) {
            throw new Error('Order Service HTTP client is not configured');
        }

        const payload = event.payload as {
            paymentId?: string;
            orderId?: string;
            userId?: string;
        };

        if (!payload?.orderId || !payload?.paymentId || !payload?.userId) {
            throw new Error('Invalid order outbox event payload');
        }

        const baseUrl = this.configService.getOrThrow<string>('ORDER_SERVICE_URL');
        const internalKey =
            this.configService.getOrThrow<string>('INTERNAL_SERVICE_KEY');

        const response = await firstValueFrom(
            this.httpService.post<{ id?: string; status?: string }>(
                `${baseUrl}/internal/orders/${payload.orderId}/${action}`,
                {
                    paymentId: payload.paymentId,
                    userId: payload.userId,
                },
                {
                    headers: {
                        'X-Service-Key': internalKey,
                    },
                    timeout: 5000,
                },
            ),
        );

        if (
            !response.data ||
            response.data.id !== payload.orderId ||
            (expectedStatus && response.data.status !== expectedStatus)
        ) {
            throw new Error('Malformed Order Service outbox response');
        }
    }

    //Bu metot yalnızca ilgili worker'ın sahip olduğu kaydın lease süresini yeniler.
    private async renewLease(eventId: string): Promise<boolean> {
        const result = await this.outboxRepository.update(
            {
                id: eventId,
                status: OutboxStatus.PROCESSING,
                lockedBy: this.workerId,
            },
            {
                lockedAt: new Date(),
            },
        );

        return result.affected === 1;
    }

    private async updatePendingMetrics(): Promise<void> {
        try {
            const pendingCount = await this.outboxRepository.count({
                where: {
                    status: OutboxStatus.PENDING,
                },
            });

            this.metricsService.setOutboxEventsPending(pendingCount);
        } catch (error: unknown) {
            this.logger.warn({
                ...this.logContext,
                event: 'pending_metrics_update_failed',
                errorType:
                    error instanceof Error
                        ? error.name
                        : 'UnknownError',
            });
        }
    }
    // cron: Worker'ın belirli aralıklarla çalışmasını sağlar.
    @Cron(CronExpression.EVERY_10_SECONDS)
    async processPendingEvents(): Promise<void> {
        if (this.running) return;

        this.running = true;

        try {
            const leaseTimeout = new Date(Date.now() - 60_000);

            const recoveryResult = await this.outboxRepository
                .createQueryBuilder()
                .update(OutboxEvent)
                .set({
                    status: OutboxStatus.PENDING,
                    nextAttemptAt: new Date(),
                    lockedAt: null,
                    lockedBy: null,
                })
                .where('status = :status', {
                    status: OutboxStatus.PROCESSING,
                })
                .andWhere('locked_at <= :timeout', {
                    timeout: leaseTimeout,
                })
                .execute();

            if (recoveryResult.affected) {
                this.metricsService.incrementOutboxEventsRecovered(
                    recoveryResult.affected,
                );

                this.logger.warn({
                    ...this.logContext,
                    event: 'events_recovered',
                    recoveredCount: recoveryResult.affected,
                    leaseTimeoutMs: 60_000,
                });
            }
            // Kayıtları transaction içinde kilitle ve sahiplen.
            const events = await this.dataSource.transaction(
                async (manager) => {
                    const pendingEvents = await manager
                        .getRepository(OutboxEvent)
                        .createQueryBuilder('event')
                        .where('event.status = :status', {
                            status: OutboxStatus.PENDING,
                        })
                        .andWhere('event.nextAttemptAt <= :now', {
                            now: new Date(),
                        })
                        .orderBy('event.createdAt', 'ASC')
                        .take(5)
                        .setLock('pessimistic_write')
                        .setOnLocked('skip_locked')
                        .getMany();

                    const lockedAt = new Date();

                    for (const event of pendingEvents) {
                        event.status = OutboxStatus.PROCESSING;
                        event.lockedAt = lockedAt;
                        event.lockedBy = this.workerId;
                    }

                    await manager.save(OutboxEvent, pendingEvents);

                    return pendingEvents;
                },
            );

            for (const event of events) {

                const eventLogContext = {
                    ...this.logContext,
                    eventId: event.id,
                    eventType: event.eventType,
                    aggregateId: event.aggregateId,
                };

                this.logger.log({
                    ...eventLogContext,
                    event: 'event_claimed',
                    attempts: event.attempts,
                });

                try {
                    const hasLease = await this.renewLease(event.id);

                    if (!hasLease) {
                        this.logger.warn({
                            ...eventLogContext,
                            event: 'lease_lost',
                            stage: 'before_send',
                        });

                        continue;
                    }

                    if (event.eventType === 'payment.succeeded') {
                        await this.deliverOrderEvent(event, 'mark-paid', 'paid');
                    } else if (event.eventType === 'payment.reservation_release') {
                        await this.deliverOrderEvent(event, 'release-payment');
                    } else {
                        await this.incidentClient.createIncident({
                            ...(event.payload as unknown as Omit<
                                CreateIncidentPayload,
                                'eventId'
                            >),
                            eventId: event.id,
                        });
                    }


                    const updateResult = await this.outboxRepository.update(
                        {
                            id: event.id,
                            status: OutboxStatus.PROCESSING,
                            lockedBy: this.workerId,
                        },
                        {
                            status: OutboxStatus.SENT,
                            sentAt: new Date(),
                            lockedAt: null,
                            lockedBy: null,
                        },
                    );

                    if (updateResult.affected !== 1) {
                        this.logger.warn({
                            ...eventLogContext,
                            event: 'lease_lost',
                            stage: 'after_send',
                        });

                        continue;
                    }
                    this.metricsService.incrementOutboxEventsSent();

                    this.logger.log({
                        ...eventLogContext,
                        event: 'event_sent',
                        status: OutboxStatus.SENT,
                        attempts: event.attempts,
                    });

                }
                catch (error: unknown) {
                    const attempts = event.attempts + 1;

                    const delaySeconds = Math.min(
                        10 * Math.pow(2, Math.min(attempts - 1, 10)),
                        300,
                    );

                    const nextAttemptAt = new Date(
                        Date.now() + delaySeconds * 1000,
                    );

                    const retryResult = await this.outboxRepository.update(
                        {
                            id: event.id,
                            status: OutboxStatus.PROCESSING,
                            lockedBy: this.workerId,
                        },
                        {
                            status: OutboxStatus.PENDING,
                            attempts,
                            nextAttemptAt,
                            lockedAt: null,
                            lockedBy: null,
                        },
                    );

                    if (retryResult.affected !== 1) {
                        this.logger.warn({
                            ...eventLogContext,
                            event: 'lease_lost',
                            stage: 'retry_update',
                        });

                        continue;
                    }
                    this.metricsService.incrementOutboxEventsRetried();

                    this.logger.warn({
                        ...eventLogContext,
                        event: 'retry_scheduled',
                        status: OutboxStatus.PENDING,
                        attempts,
                        delaySeconds,
                        nextAttemptAt: nextAttemptAt.toISOString(),
                    });
                }

            }
        } catch (error: unknown) {
            this.logger.error({
                ...this.logContext,
                event: 'worker_failed',
                errorType: error instanceof Error
                    ? error.name
                    : 'UnknownError',
            });
        } finally {
            try {
                await this.updatePendingMetrics();
            } finally {
                this.running = false;
            }
        }
    }
}
