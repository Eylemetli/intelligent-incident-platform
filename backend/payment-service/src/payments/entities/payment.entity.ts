import {
    Entity,
    Index,
    PrimaryGeneratedColumn,
    Column,
    CreateDateColumn,
    UpdateDateColumn,
} from 'typeorm';

export enum PaymentStatus {
    PENDING = 'pending',
    SUCCESS = 'success',
    FAILED = 'failed',
    REFUNDED = 'refunded',
}

export enum PaymentProcessingState {
    NONE = 'none',
    RESERVING = 'reserving',
    RESERVED = 'reserved',
    COMPLETED = 'completed',
    ABANDONED = 'abandoned',
}

@Entity('payments')
@Index('UQ_payments_order_id', ['orderId'], { unique: true })
@Index('IDX_payments_processing_recovery', ['status', 'processingState'])
export class Payment {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @Column({ name: 'order_id', type: 'uuid' })
    orderId: string;

    @Column({ name: 'user_id', type: 'uuid' })
    userId: string;

    @Column({
        name: 'amount',
        type: 'decimal',
        precision: 12,
        scale: 2,
    })
    amount: string;

    @Column({
        type: 'varchar',
        length: 3,
        default: 'TRY',
    })
    currency: string;

    @Column({
        type: 'enum',
        enum: PaymentStatus,
        default: PaymentStatus.PENDING,
    })
    status: PaymentStatus;

    @Column({
        name: 'failure_reason',
        type: 'varchar',
        length: 500,
        nullable: true,
    })
    failureReason: string | null;

    @Column({
        name: 'processing_state',
        type: 'enum',
        enum: PaymentProcessingState,
        default: PaymentProcessingState.NONE,
    })
    processingState: PaymentProcessingState;

    @Column({
        name: 'processing_result',
        type: 'varchar',
        length: 20,
        nullable: true,
    })
    processingResult: string | null;

    @Column({
        name: 'processing_failure_reason',
        type: 'varchar',
        length: 500,
        nullable: true,
    })
    processingFailureReason: string | null;

    @Column({ name: 'recovery_attempts', type: 'int', default: 0 })
    recoveryAttempts: number;

    @Column({ name: 'recovery_next_attempt_at', type: 'timestamptz', nullable: true })
    recoveryNextAttemptAt: Date | null;

    @Column({ name: 'recovery_locked_at', type: 'timestamptz', nullable: true })
    recoveryLockedAt: Date | null;

    @Column({ name: 'recovery_locked_by', type: 'varchar', length: 100, nullable: true })
    recoveryLockedBy: string | null;

    @Column({ name: 'recovery_last_error', type: 'varchar', length: 500, nullable: true })
    recoveryLastError: string | null;

    @CreateDateColumn({
        name: 'created_at',
        type: 'timestamptz',
    })
    createdAt: Date;

    @UpdateDateColumn({
        name: 'updated_at',
        type: 'timestamptz',
    })
    updatedAt: Date;
}