import { IsUUID, IsDefined } from 'class-validator';
import { CreateIncidentDto } from './create-incident.dto';

// Outbox bildirimlerinde eventId zorunludur.
export class CreateInternalIncidentDto extends CreateIncidentDto {
    @IsDefined()
    @IsUUID('4')
    eventId: string;
}