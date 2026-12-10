import { NotificationChannel } from '../enums/notification-channel.enum';
import { NotificationEventType } from '../enums/notification-event-type.enum';
import {
    IncidentSeverity,
    IncidentStatus,
} from '../../incidents/entities/incident.entity';

export class NotificationIncidentDto {
    id: string;
    title: string;
    description: string;
    sourceService: string;
    severity: IncidentSeverity;
    status: IncidentStatus;
    alertName: string | null;
    alertStartsAt: Date | null;
    createdAt: Date;
    resolvedAt: Date | null;
}

export class NotificationClaimResponseDto {
    id: string;
    incidentId: string;
    eventType: NotificationEventType;
    channel: NotificationChannel;
    lockId: string;
    attempts: number;
    incident: NotificationIncidentDto;
}