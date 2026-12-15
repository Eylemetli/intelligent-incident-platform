import {
  Injectable,
  Logger,
} from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import { DataSource, Repository } from 'typeorm';
import {
  Payment,
  PaymentProcessingState,
  PaymentStatus,
} from './entities/payment.entity';
import {
  PaymentCoordinationService,
  RemoteReservationRejectedException,
} from './payment-coordination.service';

const RECOVERY_BATCH_SIZE = 10;
const RECOVERY_LEASE_MS = 60_000;
const MAX_BACKOFF_SECONDS = 300;

@Injectable()
export class PaymentRecoveryWorker {
  private readonly logger = new Logger(PaymentRecoveryWorker.name);
  private readonly workerId = randomUUID();
  private running = false;

  constructor(
    @InjectRepository(Payment)
    private readonly paymentRepository: Repository<Payment>,
    private readonly coordinationService: PaymentCoordinationService,
    private readonly dataSource: DataSource,
  ) {}

  @Cron(CronExpression.EVERY_5_SECONDS)
  async recoverIncompletePayments(): Promise<void> {
    if (this.running) {
      return;
    }
    this.running = true;

    try {
      const claimed = await this.claimBatch();
      for (const payment of claimed) {
        await this.recoverSinglePayment(payment);
      }
    } finally {
      this.running = false;
    }
  }

  private async claimBatch(): Promise<Payment[]> {
    const now = new Date();
    const leaseExpiredBefore = new Date(now.getTime() - RECOVERY_LEASE_MS);

    return this.dataSource.transaction(async (manager) => {
      const candidates = await manager
        .createQueryBuilder(Payment, 'payment')
        .setLock('pessimistic_write')
        .setOnLocked('skip_locked')
        .where('payment.status = :pending', { pending: PaymentStatus.PENDING })
        .andWhere('payment.processingState IN (:...states)', {
          states: [
            PaymentProcessingState.RESERVING,
            PaymentProcessingState.RESERVED,
          ],
        })
        .andWhere(
          '(payment.recoveryNextAttemptAt IS NULL OR payment.recoveryNextAttemptAt <= :now)',
          { now },
        )
        .andWhere(
          '(payment.recoveryLockedAt IS NULL OR payment.recoveryLockedAt < :leaseExpiredBefore)',
          { leaseExpiredBefore },
        )
        .orderBy('payment.createdAt', 'ASC')
        .take(RECOVERY_BATCH_SIZE)
        .getMany();

      if (candidates.length === 0) {
        return [];
      }

      for (const candidate of candidates) {
        const claimToken = `${this.workerId}:${randomUUID()}`;
        await manager
          .createQueryBuilder()
          .update(Payment)
          .set({
            recoveryLockedAt: now,
            recoveryLockedBy: claimToken,
          })
          .where('id = :id', { id: candidate.id })
          .execute();
        candidate.recoveryLockedAt = now;
        candidate.recoveryLockedBy = claimToken;
      }

      return candidates;
    });
  }

  private isLeaseExpired(lockedAt: Date | null): boolean {
    if (!lockedAt) {
      return true;
    }
    return Date.now() - lockedAt.getTime() >= RECOVERY_LEASE_MS;
  }

  private async renewLease(
    paymentId: string,
    claimToken: string,
  ): Promise<boolean> {
    const result = await this.paymentRepository
      .createQueryBuilder()
      .update(Payment)
      .set({ recoveryLockedAt: new Date() })
      .where('id = :paymentId', { paymentId })
      .andWhere('recovery_locked_by = :claimToken', { claimToken })
      .andWhere('status = :pending', { pending: PaymentStatus.PENDING })
      .andWhere('processing_state IN (:...states)', {
        states: [
          PaymentProcessingState.RESERVING,
          PaymentProcessingState.RESERVED,
        ],
      })
      .execute();
    return result.affected === 1;
  }

  private async recoverSinglePayment(payment: Payment): Promise<void> {
    const claimToken = payment.recoveryLockedBy;
    if (!claimToken || this.isLeaseExpired(payment.recoveryLockedAt)) {
      this.logger.warn({
        event: 'payment_recovery_lease_invalid_or_expired',
        paymentId: payment.id,
      });
      return;
    }

    try {
      if (payment.processingState === PaymentProcessingState.RESERVING) {
        await this.coordinationService.reserveOrderForPayment(payment);
        const renewed = await this.renewLease(payment.id, claimToken);
        if (!renewed) {
          this.logger.warn({
            event: 'payment_recovery_lease_lost_before_mark_reserved',
            paymentId: payment.id,
          });
          return;
        }
        await this.coordinationService.markReservationAcquired(
          payment.id,
          payment.userId,
          claimToken,
        );
      }

      await this.coordinationService.finalizeCoordinatedPayment(
        payment.id,
        payment.userId,
        claimToken,
      );
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message.slice(0, 500) : 'Recovery error';

      if (
        payment.processingState === PaymentProcessingState.RESERVING &&
        error instanceof RemoteReservationRejectedException
      ) {
        try {
          await this.coordinationService.abandonReservingPayment(
            payment.id,
            payment.userId,
            claimToken,
            message,
          );
        } catch (abandonError: unknown) {
          this.logger.warn({
            event: 'payment_recovery_abandon_failed',
            paymentId: payment.id,
            error:
              abandonError instanceof Error
                ? abandonError.message
                : 'Abandon error',
          });
        }
        return;
      }

      const nextAttempts = payment.recoveryAttempts + 1;
      const delaySeconds = Math.min(
        Math.pow(2, nextAttempts) * 5,
        MAX_BACKOFF_SECONDS,
      );
      const nextAttemptAt = new Date(Date.now() + delaySeconds * 1000);

      this.logger.warn({
        event: 'payment_recovery_retry_scheduled',
        paymentId: payment.id,
        attempts: nextAttempts,
        nextAttemptAt: nextAttemptAt.toISOString(),
        error: message,
      });

      await this.paymentRepository
        .createQueryBuilder()
        .update(Payment)
        .set({
          recoveryAttempts: nextAttempts,
          recoveryNextAttemptAt: nextAttemptAt,
          recoveryLockedAt: null,
          recoveryLockedBy: null,
          recoveryLastError: message,
        })
        .where('id = :id', { id: payment.id })
        .andWhere('recovery_locked_by = :claimToken', { claimToken })
        .andWhere('status = :pending', { pending: PaymentStatus.PENDING })
        .andWhere('processing_state IN (:...states)', {
          states: [
            PaymentProcessingState.RESERVING,
            PaymentProcessingState.RESERVED,
          ],
        })
        .execute();
    }
  }
}
