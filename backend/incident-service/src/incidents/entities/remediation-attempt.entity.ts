import {
    Check,
    Column,
    CreateDateColumn,
    Entity,
    Index,
    JoinColumn,
    ManyToOne,
    PrimaryGeneratedColumn,
    UpdateDateColumn,
} from 'typeorm';
import { Incident } from './incident.entity';

export enum RemediationStatus {
    PENDING = 'pending',
    RUNNING = 'running',
    VERIFICATION_PENDING = 'verification_pending',
    SUCCEEDED = 'succeeded',
    FAILED = 'failed',
    SKIPPED = 'skipped',
}

export enum RemediationAction {
    DEPLOYMENT_RESTART = 'deployment_restart',
}

@Entity('remediation_attempts')
@Check('chk_remediation_attempts_attempt_positive', '"attempt_number" > 0')
@Check(
    'chk_remediation_attempts_claim_token_hash_format',
    `"claim_token_hash" IS NULL OR "claim_token_hash" ~ '^[0-9a-f]{64}$'`,
)
@Index('uq_remediation_attempts_idempotency_key', ['idempotencyKey'], {
    unique: true,
})
@Index('uq_remediation_attempts_incident_attempt', ['incidentId', 'attemptNumber'], {
    unique: true,
})
@Index('idx_remediation_attempts_incident_created', ['incidentId', 'createdAt'])
@Index('idx_remediation_attempts_target_created', ['targetService', 'createdAt'])
@Index('idx_remediation_attempts_status_created', ['status', 'createdAt'])
@Index('uq_remediation_attempts_active_target', ['targetService'], {
    unique: true,
    where: `"status" IN ('pending', 'running', 'verification_pending')`,
})
export class RemediationAttempt {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @Column({ name: 'incident_id', type: 'uuid' })
    incidentId: string;

    @ManyToOne(() => Incident, { onDelete: 'RESTRICT' })
    @JoinColumn({ name: 'incident_id' })
    incident: Incident;

    @Column({ name: 'target_service', type: 'varchar', length: 100 })
    targetService: string;

    @Column({
        type: 'enum',
        enum: RemediationAction,
        enumName: 'remediation_action_enum',
        default: RemediationAction.DEPLOYMENT_RESTART,
    })
    action: RemediationAction;

    @Column({
        type: 'enum',
        enum: RemediationStatus,
        enumName: 'remediation_status_enum',
        default: RemediationStatus.PENDING,
    })
    status: RemediationStatus;

    @Column({ name: 'attempt_number', type: 'integer' })
    attemptNumber: number;

    @Column({ name: 'idempotency_key', type: 'varchar', length: 200 })
    idempotencyKey: string;

    @Column({ name: 'failure_reason', type: 'text', nullable: true })
    failureReason: string | null;

    @Column({ name: 'claim_token_hash', type: 'varchar', length: 64, nullable: true, select: false })
    claimTokenHash: string | null;

    @Column({ name: 'lease_expires_at', type: 'timestamptz', nullable: true })
    leaseExpiresAt: Date | null;

    @Column({ name: 'failure_code', type: 'varchar', length: 64, nullable: true })
    failureCode: string | null;

    @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
    createdAt: Date;

    @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
    updatedAt: Date;

    @Column({ name: 'started_at', type: 'timestamptz', nullable: true })
    startedAt: Date | null;

    @Column({ name: 'completed_at', type: 'timestamptz', nullable: true })
    completedAt: Date | null;

    @Column({ name: 'restart_requested_at', type: 'timestamptz', nullable: true })
    restartRequestedAt: Date | null;

    @Column({ name: 'verification_deadline_at', type: 'timestamptz', nullable: true })
    verificationDeadlineAt: Date | null;
}
