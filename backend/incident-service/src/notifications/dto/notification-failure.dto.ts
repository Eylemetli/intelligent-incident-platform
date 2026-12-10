import {
    IsString,
    IsNotEmpty,
    MaxLength,
    Matches,
} from 'class-validator';

import { NotificationLockDto } from './notification-lock.dto';

export class NotificationFailureDto extends NotificationLockDto {

    @IsString()
    @IsNotEmpty()
    @MaxLength(1000)
    @Matches(/\S/, {
        message: 'errorMessage must not contain only whitespace',
    })
    errorMessage: string;
}