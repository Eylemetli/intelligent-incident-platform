import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    CreateDateColumn,
    UpdateDateColumn,
    ManyToOne,
    JoinColumn,
    Index,
} from 'typeorm';

import { Incident } from '../../incidents/entities/incident.entity';
import { NotificationEventType } from '../enums/notification-event-type.enum';
import { NotificationChannel } from '../enums/notification-channel.enum';
import { NotificationStatus } from '../enums/notification-status.enum';

@Entity('notification_deliveries')

// Aynı olay ve kanal için ikinci bildirim kaydını engeller.
@Index(
    'uq_notification_incident_event_channel',
    ['incidentId', 'eventType', 'channel'],
    { unique: true },
)

// Bekleyen bildirimlerin sorgulanmasını hızlandırır.
@Index(
    'idx_notification_status_next_attempt',
    ['status', 'nextAttemptAt'],
)
export class NotificationDelivery {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @Column({ name: 'incident_id', type: 'uuid' })
    incidentId: string;

    @ManyToOne(() => Incident, { onDelete: 'RESTRICT' })
    @JoinColumn({ name: 'incident_id' })
    incident: Incident;

    @Column({
        name: 'event_type',
        type: 'enum',
        enum: NotificationEventType,
    })
    eventType: NotificationEventType;

    @Column({
        type: 'enum',
        enum: NotificationChannel,
    })
    channel: NotificationChannel;

    @Column({
        type: 'enum',
        enum: NotificationStatus,
        default: NotificationStatus.PENDING,
    })
    status: NotificationStatus;

    @Column({ type: 'integer', default: 0 })
    attempts: number;

    @Column({
        name: 'last_error',
        type: 'text',
        nullable: true,
    })
    lastError: string | null;

    // Başarısız bildirimlerin yeniden denenme zamanı.
    @Column({
        name: 'next_attempt_at',
        type: 'timestamptz',
        default: () => 'CURRENT_TIMESTAMP',
    })
    nextAttemptAt: Date;

    // Eşzamanlı gönderimleri kontrol etmek için kilit bilgileri.
    @Column({
        name: 'locked_at',
        type: 'timestamptz',
        nullable: true,
    })
    lockedAt: Date | null;

    @Column({
        name: 'locked_by',
        type: 'uuid',
        nullable: true,
    })
    lockedBy: string | null;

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

    @Column({
        name: 'sent_at',
        type: 'timestamptz',
        nullable: true,
    })
    sentAt: Date | null;
}