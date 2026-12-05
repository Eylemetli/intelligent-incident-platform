import {
    IsEnum,
    IsNotEmpty,
    IsString,
    MaxLength,
    IsISO8601,
    ValidateIf,
    Matches,
} from 'class-validator';

import { IncidentSeverity } from '../entities/incident.entity';
import { MonitoringAlertStatus } from '../enums/monitoring-alert-status.enum';

export class MonitoringAlertDto {
    @IsString()
    @IsNotEmpty()
    @MaxLength(100)
    alertName: string;

    // Ayni alarmin tekrar gonderilmesini ayirt etmek icin.
    @IsString()
    @IsNotEmpty()
    @MaxLength(128)
    fingerprint: string;

    @IsEnum(MonitoringAlertStatus)
    status: MonitoringAlertStatus;

    @IsString()
    @IsNotEmpty()
    @MaxLength(100)
    sourceService: string;

    @IsEnum(IncidentSeverity)
    severity: IncidentSeverity;

    @IsString()
    @IsNotEmpty()
    @MaxLength(200)
    title: string;

    @IsString()
    @IsNotEmpty()
    @MaxLength(5000)
    description: string;

    // Alarmin baslangic zamani.
    @IsISO8601({ strict: true, strictSeparator: true })
    @Matches(/T.*(?:Z|[+-]\d{2}:\d{2})$/)
    startsAt: string;

    // Resolved bildirimlerinde bitis zamani zorunludur.
    @ValidateIf(
        (dto: MonitoringAlertDto) =>
            dto.status === MonitoringAlertStatus.RESOLVED ||
            dto.endsAt !== undefined,
    )
    @IsISO8601({ strict: true, strictSeparator: true })
    @Matches(/T.*(?:Z|[+-]\d{2}:\d{2})$/)
    endsAt?: string;
}