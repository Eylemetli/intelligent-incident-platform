import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    CreateDateColumn,
    UpdateDateColumn,
} from 'typeorm';

import { Index } from 'typeorm';

export enum IncidentSeverity {
    LOW = 'low',
    MEDIUM = 'medium',
    HIGH = 'high',
    CRITICAL = 'critical',
}

export enum IncidentStatus {
    OPEN = 'open',
    INVESTIGATING = 'investigating',
    RESOLVED = 'resolved',
}
export enum IncidentSource {
    MANUAL = 'manual',
    APPLICATION = 'application',
    MONITORING = 'monitoring',
}
//Bu entity n8n otomasyonlarında ve Grafana dashboard'unda kullanacağımız olay bilgilerini saklayacak.
@Entity('incidents')
@Index(
    'uq_incidents_alert_occurrence',
    ['alertFingerprint', 'alertStartsAt'],
    {
        unique: true,
        where: '"alert_fingerprint" IS NOT NULL AND "alert_starts_at" IS NOT NULL',
    },
)
export class Incident {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @Column({ type: 'varchar', length: 200 })
    title: string;

    @Column({ type: 'text' })
    description: string;

    @Column({
        name: 'source_service',
        type: 'varchar',
        length: 100,
    })
    sourceService: string;
    // Incident kaydinin olusturulma kaynagi.
    @Column({
        type: 'enum',
        enum: IncidentSource,
        default: IncidentSource.MANUAL,
    })
    source: IncidentSource;

    // Prometheus alarm adi.
    @Column({
        name: 'alert_name',
        type: 'varchar',
        length: 100,
        nullable: true,
    })
    alertName: string | null;

    // Alertmanager tarafindan uretilen alarm kimligi.
    @Column({
        name: 'alert_fingerprint',
        type: 'varchar',
        length: 128,
        nullable: true,
    })
    alertFingerprint: string | null;

    // Ayni alarmin farkli olusumlarini ayirt etmek icin.
    @Column({
        name: 'alert_starts_at',
        type: 'timestamptz',
        nullable: true,
    })
    alertStartsAt: Date | null;

    @Column({
        type: 'enum',
        enum: IncidentSeverity,
        default: IncidentSeverity.MEDIUM,
    })
    severity: IncidentSeverity;

    @Column({
        type: 'enum',
        enum: IncidentStatus,
        default: IncidentStatus.OPEN,
    })
    status: IncidentStatus;

    @Column({
        name: 'error_code',
        type: 'varchar',
        length: 100,
        nullable: true,
    })
    errorCode: string | null;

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
        name: 'resolved_at',
        type: 'timestamptz',
        nullable: true,
    })
    resolvedAt: Date | null;

    @Index('uq_incidents_event_id', { unique: true })
    @Column({
        name: 'event_id',
        type: 'uuid',
        nullable: true,
    })
    eventId: string | null;
}