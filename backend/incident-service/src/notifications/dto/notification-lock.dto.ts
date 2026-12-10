import { IsUUID } from 'class-validator';

export class NotificationLockDto {

    // Bildirimi alan worker işlemine ait kilit kimliği.
    @IsUUID('4')
    lockId: string;
}