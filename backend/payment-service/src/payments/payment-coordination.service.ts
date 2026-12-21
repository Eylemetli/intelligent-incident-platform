import {
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import axios from 'axios';
import { firstValueFrom } from 'rxjs';
import { DataSource, Repository } from 'typeorm';
import {
  OutboxEvent,
  OutboxStatus,
} from '../outbox/entities/outbox-event.entity';
import {
  PaymentProcessResult,
  ProcessPaymentDto,
} from './dto/process-payment.dto';
import {
  Payment,
  PaymentProcessingState,
  PaymentStatus,
} from './entities/payment.entity';

interface OrderReservationResponse {
  id: string;
  userId: string;
  status: string;
  paymentReservationId?: string | null;
}

export class RemoteReservationRejectedException extends ConflictException {
  constructor(message: string) {
    super(message);
  }
}

function isNestErrorPayload(
  data: unknown,
  expectedStatus: number,
): data is { statusCode: number; message: unknown } {
  return (
    typeof data === 'object' &&
    data !== null &&
    (data as { statusCode?: unknown }).statusCode === expectedStatus &&
    'message' in data
  );
}

@Injectable()
export class PaymentCoordinationService {
  constructor(
    @InjectRepository(Payment)
    private readonly paymentRepository: Repository<Payment>,
    private readonly httpService: HttpService,
    private readonly configService: ConfigService,
    private readonly dataSource: DataSource,
  ) {}

  async acquireProcessingIntent(
    paymentId: string,
    userId: string,
    dto: ProcessPaymentDto,
  ): Promise<Payment> {
    const failureReason =
      dto.result === PaymentProcessResult.FAILED
        ? (dto.failureReason ?? null)
        : null;

    const updateResult = await this.paymentRepository
      .createQueryBuilder()
      .update(Payment)
      .set({
        processingState: PaymentProcessingState.RESERVING,
        processingResult: dto.result,
        processingFailureReason: failureReason,
      })
      .where('id = :paymentId', { paymentId })
      .andWhere('user_id = :userId', { userId })
      .andWhere('status = :pending', { pending: PaymentStatus.PENDING })
      .andWhere('processing_state = :none', {
        none: PaymentProcessingState.NONE,
      })
      .returning('*')
      .execute();

    if (updateResult.affected === 1) {
      const updated = await this.paymentRepository.findOne({
        where: { id: paymentId, userId },
      });
      if (!updated) {
        throw new NotFoundException('Ödeme bulunamadı');
      }
      return updated;
    }

    const existing = await this.paymentRepository.findOne({
      where: { id: paymentId, userId },
    });

    if (!existing) {
      throw new NotFoundException('Ödeme bulunamadı');
    }

    if (existing.status !== PaymentStatus.PENDING) {
      throw new ConflictException('Yalnızca bekleyen ödemeler işlenebilir');
    }

    if (existing.processingState === PaymentProcessingState.ABANDONED) {
      throw new ConflictException('Terk edilmiş ödeme işlemi yeniden başlatılamaz');
    }

    if (
      existing.processingResult !== dto.result ||
      (existing.processingFailureReason ?? null) !== failureReason
    ) {
      throw new ConflictException(
        'Bu ödeme için farklı bir işleme sonucu zaten başlatılmış',
      );
    }

    return existing;
  }

  async reserveOrderForPayment(payment: Payment): Promise<void> {
    const baseUrl = this.configService.getOrThrow<string>('ORDER_SERVICE_URL');
    const internalKey =
      this.configService.getOrThrow<string>('INTERNAL_SERVICE_KEY');

    try {
      const response = await firstValueFrom(
        this.httpService.post<OrderReservationResponse>(
          `${baseUrl}/internal/orders/${payment.orderId}/reserve-payment`,
          {
            paymentId: payment.id,
            userId: payment.userId,
          },
          {
            headers: {
              'X-Service-Key': internalKey,
            },
            timeout: 5000,
          },
        ),
      );

      const data = response.data;
      if (
        !data ||
        data.id !== payment.orderId ||
        data.userId !== payment.userId ||
        data.paymentReservationId !== payment.id ||
        data.status !== 'confirmed'
      ) {
        throw new ServiceUnavailableException(
          'Order Service geçersiz rezervasyon yanıtı döndürdü',
        );
      }
    } catch (error: unknown) {
      if (error instanceof ServiceUnavailableException) {
        throw error;
      }

      if (axios.isAxiosError(error)) {
        const status = error.response?.status;
        if (status === 404 && isNestErrorPayload(error.response?.data, 404)) {
          throw new RemoteReservationRejectedException('Sipariş bulunamadı');
        }
        if (status === 409 && isNestErrorPayload(error.response?.data, 409)) {
          throw new RemoteReservationRejectedException(
            'Sipariş ödeme rezervasyonu için uygun durumda değil',
          );
        }
        if (status === 401 || status === 403) {
          throw new ServiceUnavailableException(
            'Order Service dahili kimlik doğrulaması başarısız',
          );
        }
        if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') {
          throw new ServiceUnavailableException(
            'Order Service rezervasyon yanıt süresi aşıldı',
          );
        }
      }

      throw new ServiceUnavailableException(
        'Order Service rezervasyon isteği başarısız oldu',
      );
    }
  }

  async markReservationAcquired(
    paymentId: string,
    userId: string,
    leaseToken?: string,
  ): Promise<Payment> {
    const query = this.paymentRepository
      .createQueryBuilder()
      .update(Payment)
      .set({ processingState: PaymentProcessingState.RESERVED })
      .where('id = :paymentId', { paymentId })
      .andWhere('user_id = :userId', { userId })
      .andWhere('status = :pending', { pending: PaymentStatus.PENDING })
      .andWhere('processing_state = :reserving', {
        reserving: PaymentProcessingState.RESERVING,
      });

    if (leaseToken) {
      query.andWhere('recovery_locked_by = :leaseToken', { leaseToken });
    }

    const result = await query.execute();

    if (result.affected !== 1) {
      if (leaseToken) {
        throw new ConflictException(
          'Ödeme rezervasyon durumu güncellenemedi (geçersiz veya süresi dolmuş lease)',
        );
      }
      const existing = await this.paymentRepository.findOne({
        where: { id: paymentId, userId },
      });
      if (!existing) {
        throw new NotFoundException('Ödeme bulunamadı');
      }
      if (
        existing.status === PaymentStatus.PENDING &&
        existing.processingState === PaymentProcessingState.RESERVED
      ) {
        return existing;
      }
      throw new ConflictException(
        'Ödeme rezervasyon durumu güncellenemedi',
      );
    }

    const updated = await this.paymentRepository.findOne({
      where: { id: paymentId, userId },
    });
    if (!updated) {
      throw new NotFoundException('Ödeme bulunamadı');
    }
    return updated;
  }

  async coordinateReservation(
    paymentId: string,
    userId: string,
    dto: ProcessPaymentDto,
  ): Promise<Payment> {
    const intent = await this.acquireProcessingIntent(paymentId, userId, dto);
    if (intent.processingState === PaymentProcessingState.RESERVED) {
      return intent;
    }

    await this.reserveOrderForPayment(intent);
    return this.markReservationAcquired(paymentId, userId);
  }

  async finalizeCoordinatedPayment(
    paymentId: string,
    userId: string,
    leaseToken?: string,
  ): Promise<Payment> {
    return this.dataSource.transaction(async (manager) => {
      const existing = await manager.findOne(Payment, {
        where: { id: paymentId, userId },
        lock: { mode: 'pessimistic_write' },
      });

      if (!existing) {
        throw new NotFoundException('Ödeme bulunamadı');
      }

      if (existing.status !== PaymentStatus.PENDING) {
        throw new ConflictException('Yalnızca bekleyen ödemeler sonuçlandırılabilir');
      }

      if (existing.processingState !== PaymentProcessingState.RESERVED) {
        throw new ConflictException(
          'Ödeme rezervasyonu tamamlanmadan sonuçlandırılamaz',
        );
      }

      if (
        existing.processingResult !== PaymentProcessResult.SUCCESS &&
        existing.processingResult !== PaymentProcessResult.FAILED
      ) {
        throw new ConflictException('Geçersiz ödeme işleme niyeti');
      }

      if (
        existing.processingResult === PaymentProcessResult.FAILED &&
        (typeof existing.processingFailureReason !== 'string' ||
          existing.processingFailureReason.trim().length === 0)
      ) {
        throw new ConflictException('Başarısız ödeme için hata nedeni eksik');
      }

      const finalStatus =
        existing.processingResult === PaymentProcessResult.SUCCESS
          ? PaymentStatus.SUCCESS
          : PaymentStatus.FAILED;
      const finalFailureReason =
        finalStatus === PaymentStatus.FAILED
          ? existing.processingFailureReason!.trim()
          : null;

      const updateQuery = manager
        .createQueryBuilder()
        .update(Payment)
        .set({
          status: finalStatus,
          failureReason: finalFailureReason,
          processingState: PaymentProcessingState.COMPLETED,
          recoveryLockedAt: null,
          recoveryLockedBy: null,
          recoveryLastError: null,
        })
        .where('id = :paymentId', { paymentId })
        .andWhere('user_id = :userId', { userId })
        .andWhere('status = :pending', { pending: PaymentStatus.PENDING })
        .andWhere('processing_state = :reserved', {
          reserved: PaymentProcessingState.RESERVED,
        });

      if (leaseToken) {
        updateQuery.andWhere('recovery_locked_by = :leaseToken', {
          leaseToken,
        });
      }

      const updateResult = await updateQuery.execute();

      if (updateResult.affected !== 1) {
        throw new ConflictException('Ödeme eşzamanlı olarak güncellendi');
      }

      const updatedPayment = await manager.findOne(Payment, {
        where: { id: paymentId, userId },
      });
      if (!updatedPayment) {
        throw new NotFoundException('Ödeme bulunamadı');
      }

      if (finalStatus === PaymentStatus.SUCCESS) {
        const succeededEvent = manager.create(OutboxEvent, {
          eventType: 'payment.succeeded',
          aggregateId: updatedPayment.id,
          payload: {
            paymentId: updatedPayment.id,
            orderId: updatedPayment.orderId,
            userId: updatedPayment.userId,
          },
          status: OutboxStatus.PENDING,
          attempts: 0,
          nextAttemptAt: new Date(),
          sentAt: null,
        });
        await manager.save(OutboxEvent, succeededEvent);
      } else {
        const failedEvent = manager.create(OutboxEvent, {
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
        await manager.save(OutboxEvent, failedEvent);

        const releaseEvent = manager.create(OutboxEvent, {
          eventType: 'payment.reservation_release',
          aggregateId: updatedPayment.id,
          payload: {
            paymentId: updatedPayment.id,
            orderId: updatedPayment.orderId,
            userId: updatedPayment.userId,
          },
          status: OutboxStatus.PENDING,
          attempts: 0,
          nextAttemptAt: new Date(),
          sentAt: null,
        });
        await manager.save(OutboxEvent, releaseEvent);
      }

      return updatedPayment;
    });
  }

  async abandonReservingPayment(
    paymentId: string,
    userId: string,
    leaseToken: string,
    reason: string,
  ): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const updateResult = await manager
        .createQueryBuilder()
        .update(Payment)
        .set({
          processingState: PaymentProcessingState.ABANDONED,
          recoveryLockedAt: null,
          recoveryLockedBy: null,
          recoveryLastError: reason.slice(0, 500),
        })
        .where('id = :paymentId', { paymentId })
        .andWhere('user_id = :userId', { userId })
        .andWhere('status = :pending', { pending: PaymentStatus.PENDING })
        .andWhere('processing_state = :reserving', {
          reserving: PaymentProcessingState.RESERVING,
        })
        .andWhere('recovery_locked_by = :leaseToken', { leaseToken })
        .execute();

      if (updateResult.affected !== 1) {
        throw new ConflictException(
          'Ödeme terk edilemedi (geçersiz lease veya durum değişmiş)',
        );
      }

      const existing = await manager.findOne(Payment, {
        where: { id: paymentId, userId },
      });
      if (!existing) {
        throw new NotFoundException('Ödeme bulunamadı');
      }

      const releaseEvent = manager.create(OutboxEvent, {
        eventType: 'payment.reservation_release',
        aggregateId: existing.id,
        payload: {
          paymentId: existing.id,
          orderId: existing.orderId,
          userId: existing.userId,
        },
        status: OutboxStatus.PENDING,
        attempts: 0,
        nextAttemptAt: new Date(),
        sentAt: null,
      });
      await manager.save(OutboxEvent, releaseEvent);
    });
  }

  async processCoordinated(
    paymentId: string,
    userId: string,
    dto: ProcessPaymentDto,
  ): Promise<Payment> {
    await this.coordinateReservation(paymentId, userId, dto);
    return this.finalizeCoordinatedPayment(paymentId, userId);
  }
}
