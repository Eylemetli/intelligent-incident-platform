import {
    Injectable,
    Logger,
    BadRequestException,
    ConflictException,
    ForbiddenException,
    NotFoundException,
    ServiceUnavailableException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { HttpService } from '@nestjs/axios';
import { ConfigService } from '@nestjs/config';
import { firstValueFrom } from 'rxjs';
import axios from 'axios';
import { DataSource, QueryFailedError, Repository } from 'typeorm';
import {
    OutboxEvent,
    OutboxStatus,
} from '../outbox/entities/outbox-event.entity';
import { Payment, PaymentStatus } from './entities/payment.entity';
import { CreatePaymentDto } from './dto/create-payment.dto';
import {
    OrderResponse,
    isValidOrderResponse,
} from './interfaces/order-response.interface';
import {
    ProcessPaymentDto,
    PaymentProcessResult,
} from './dto/process-payment.dto';
import { MetricsService } from '../metrics/metrics.service';

@Injectable()
export class PaymentsService {

    private readonly logger = new Logger(PaymentsService.name);

    constructor(
        @InjectRepository(Payment)
        private readonly paymentRepository: Repository<Payment>,
        private readonly httpService: HttpService,
        private readonly configService: ConfigService,
        private readonly dataSource: DataSource,
        private readonly metricsService: MetricsService,
    ) { }
    async create(
        dto: CreatePaymentDto,
        userId: string,
        token: string,
    ): Promise<Payment> {
        const amount = dto.amount.toFixed(2);
        const currency = dto.currency?.toUpperCase() ?? 'TRY';

        // Önce aynı sipariş için ödeme var mı?
        const existingPayment = await this.paymentRepository.findOne({
            where: { orderId: dto.orderId },
        });

        if (existingPayment) {
            return this.resolveExistingPayment(
                existingPayment,
                userId,
                amount,
                currency,
            );
        }

        // Siparişi Order Service üzerinden doğrula
        const order = await this.getOrder(dto.orderId, token);

        if (order.userId !== userId) {
            throw new NotFoundException('Sipariş bulunamadı');
        }

        if (order.status !== 'confirmed') {
            throw new ConflictException(
                'Yalnızca onaylanmış siparişler için ödeme oluşturulabilir',
            );
        }

        if (
            Number(order.totalAmount) !== Number(amount) ||
            order.currency !== currency
        ) {
            throw new BadRequestException(
                'Ödeme tutarı veya para birimi siparişle uyuşmuyor',
            );
        }

        const payment = this.paymentRepository.create({
            orderId: order.id,
            userId,
            amount,
            currency,
            status: PaymentStatus.PENDING,
            failureReason: null,
        });

        try {
            const savedPayment =
                await this.paymentRepository.save(payment);

            this.metricsService.incrementPaymentsCreated();

            return savedPayment;
        } catch (error: unknown) {
            // PostgreSQL unique constraint violation: 23505
            if (
                error instanceof QueryFailedError &&
                (error.driverError as { code?: string })?.code === '23505'
            ) {
                const savedPayment = await this.paymentRepository.findOne({
                    where: { orderId: dto.orderId },
                });

                if (savedPayment) {
                    return this.resolveExistingPayment(
                        savedPayment,
                        userId,
                        amount,
                        currency,
                    );
                }

                throw new ConflictException(
                    'Ödeme eşzamanlı olarak oluşturuluyor, tekrar deneyin',
                );
            }

            throw error;
        }
    }

    private resolveExistingPayment(
        payment: Payment,
        userId: string,
        amount: string,
        currency: string,
    ): Payment {
        // Başka kullanıcıya ait ödeme kaydının varlığını açığa çıkarma.
        if (payment.userId !== userId) {
            throw new NotFoundException('Sipariş bulunamadı');
        }

        if (
            payment.amount !== amount ||
            payment.currency !== currency
        ) {
            throw new ConflictException(
                'Bu sipariş için farklı bilgilerle ödeme kaydı mevcut',
            );
        }

        return payment;
    }



    private async getOrder(
        orderId: string,
        token: string,
    ): Promise<OrderResponse> {
        const baseUrl =
            this.configService.getOrThrow<string>('ORDER_SERVICE_URL');

        const startTime = Date.now();

        const logContext = {
            sourceService: 'payment-service',
            targetService: 'order-service',
            operation: 'getOrder',
            orderId,
        };

        this.logger.log({
            ...logContext,
            event: 'request_started',
        });

        try {
            const response = await firstValueFrom(
                this.httpService.get<OrderResponse>(
                    `${baseUrl}/orders/${orderId}`,
                    {
                        headers: {
                            Authorization: `Bearer ${token}`,
                        },
                        timeout: 5000,
                    },
                ),
            );

            // Hatalı veya farklı siparişe ait response'u kabul etme.
            if (!isValidOrderResponse(response.data, orderId)) {
                throw new ServiceUnavailableException(
                    'Order Service geçersiz yanıt döndürdü',
                );
            }

            this.logger.log({
                ...logContext,
                event: 'request_completed',
                statusCode: response.status,
                durationMs: Date.now() - startTime,
            });

            return response.data;

        } catch (error: unknown) {
            const axiosError = axios.isAxiosError(error);
            const status = axiosError
                ? error.response?.status
                : undefined;

            const errorLog = {
                ...logContext,
                event: 'request_failed',
                upstreamStatusCode: status ?? null,
                durationMs: Date.now() - startTime,
                errorCode: axiosError
                    ? error.code ?? 'UNKNOWN_ERROR'
                    : 'UNKNOWN_ERROR',
            };

            if (status === 404) {
                this.logger.warn(errorLog);
            } else {
                this.logger.error(errorLog);
            }

            // Response doğrulamasında oluşturulan hatayı koru.
            if (error instanceof ServiceUnavailableException) {
                throw error;
            }

            if (axios.isAxiosError(error)) {
                if (status === 404) {
                    throw new NotFoundException('Sipariş bulunamadı');
                }

                if (status === 401 || status === 403) {
                    throw new ServiceUnavailableException(
                        'Order Service kimlik doğrulaması başarısız',
                    );
                }

                if (
                    error.code === 'ECONNABORTED' ||
                    error.code === 'ETIMEDOUT'
                ) {
                    throw new ServiceUnavailableException(
                        'Order Service yanıt süresi aşıldı',
                    );
                }

                if (status && status >= 500) {
                    throw new ServiceUnavailableException(
                        'Order Service geçici olarak kullanılamıyor',
                    );
                }
            }

            throw new ServiceUnavailableException(
                'Order Service ile iletişim kurulamadı',
            );
        }
    }


    async process(
        paymentId: string,
        userId: string,
        dto: ProcessPaymentDto,
    ): Promise<Payment> {
        const status =
            dto.result === PaymentProcessResult.SUCCESS
                ? PaymentStatus.SUCCESS
                : PaymentStatus.FAILED;

        const failureReason =
            status === PaymentStatus.FAILED
                ? dto.failureReason!
                : null;

        const processedPayment = await this.dataSource.transaction(
            async (manager) => {
                // 1. Ödemeyi yalnızca pending durumundaysa güncelle
                const result = await manager
                    .createQueryBuilder()
                    .update(Payment)
                    .set({
                        status,
                        failureReason,
                    })
                    .where('id = :paymentId', { paymentId })
                    .andWhere('user_id = :userId', { userId })
                    .andWhere('status = :pending', {
                        pending: PaymentStatus.PENDING,
                    })
                    .execute();

                if (result.affected !== 1) {
                    const existingPayment = await manager.findOne(Payment, {
                        where: {
                            id: paymentId,
                            userId,
                        },
                    });

                    if (!existingPayment) {
                        throw new NotFoundException('Ödeme bulunamadı');
                    }

                    throw new ConflictException(
                        'Yalnızca bekleyen ödemeler işlenebilir',
                    );
                }

                // 2. Güncellenmiş ödemeyi getir
                const updatedPayment = await manager.findOne(Payment, {
                    where: {
                        id: paymentId,
                        userId,
                    },
                });

                if (!updatedPayment) {
                    throw new NotFoundException('Ödeme bulunamadı');
                }

                // 3. Ödeme başarısızsa Outbox kaydı oluştur
                if (updatedPayment.status === PaymentStatus.FAILED) {
                    const outboxEvent = manager.create(OutboxEvent, {
                        eventType: 'payment.failed',
                        aggregateId: updatedPayment.id,
                        payload: {
                            title: 'Ödeme işlemi başarısız',
                            description:
                                `Payment ID: ${updatedPayment.id}. ` +
                                `Hata: ${updatedPayment.failureReason ?? 'Bilinmeyen hata'}`,
                            sourceService: 'payment-service',
                            severity: 'high',
                            errorCode: 'PAYMENT_FAILED',
                        },
                        status: OutboxStatus.PENDING,
                        attempts: 0,
                        nextAttemptAt: new Date(),
                        sentAt: null,
                    });

                    await manager.save(OutboxEvent, outboxEvent);
                }

                // Transaction başarıyla tamamlanınca commit edilir
                return updatedPayment;
            });

        this.metricsService.incrementPaymentsProcessed(
            status === PaymentStatus.SUCCESS
                ? 'success'
                : 'failed',
        );

        if (processedPayment.status === PaymentStatus.FAILED) {
            this.metricsService.incrementOutboxEventsCreated();
        }

        return processedPayment;
    }
}