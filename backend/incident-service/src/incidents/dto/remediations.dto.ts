import { BadRequestException } from '@nestjs/common';
import {
    IsIn,
    IsNotEmpty,
    IsString,
    IsUUID,
    Matches,
    MaxLength,
} from 'class-validator';
import { RemediationAction } from '../entities/remediation-attempt.entity';
import {
    ALLOWED_AMBIGUOUS_FAILURE_CODES,
    ALLOWED_DEFINITIVE_FAILURE_CODES,
} from '../remediations.types';

const ALLOWED_REMEDIATION_TARGETS = ['auth-service', 'order-service', 'payment-service'] as const;
const HEX64_REGEX = /^[0-9a-f]{64}$/;
const NO_EDGE_WS_OR_CTRL_REGEX = /^(?!\s)(?!.*\s$)[^\x00-\x1f\x7f]+$/;

export class AuthorizeRemediationDto {
    @IsUUID('all', { message: 'incidentId must be a valid UUID' })
    incidentId: string;

    @IsString()
    @IsIn(ALLOWED_REMEDIATION_TARGETS, {
        message: 'targetService must be an allowlisted backend service',
    })
    targetService: string;

    @IsString()
    @IsIn([RemediationAction.DEPLOYMENT_RESTART], {
        message: 'action must be deployment_restart',
    })
    action: RemediationAction;

    @IsString()
    @IsNotEmpty({ message: 'idempotencyKey must not be empty' })
    @MaxLength(200, { message: 'idempotencyKey must not exceed 200 characters' })
    @Matches(NO_EDGE_WS_OR_CTRL_REGEX, {
        message: 'idempotencyKey must not contain surrounding whitespace or control characters',
    })
    idempotencyKey: string;
}

export class ClaimRemediationDto {}

export function assertEmptyClaimBody(body: unknown): void {
    if (body === undefined) {
        return;
    }
    if (body === null || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length > 0) {
        throw new BadRequestException('Claim request body must be empty');
    }
}

export class ReportAcceptedDto {
    @IsString({ message: 'claimToken must be a string' })
    @Matches(HEX64_REGEX, { message: 'claimToken format is invalid' })
    claimToken: string;
}

export class ReportFailedDto {
    @IsString({ message: 'claimToken must be a string' })
    @Matches(HEX64_REGEX, { message: 'claimToken format is invalid' })
    claimToken: string;

    @IsString()
    @IsIn([...ALLOWED_DEFINITIVE_FAILURE_CODES], {
        message: 'failureCode must be an allowlisted definitive failure code',
    })
    failureCode: string;
}

export class ReportAmbiguousDto {
    @IsString({ message: 'claimToken must be a string' })
    @Matches(HEX64_REGEX, { message: 'claimToken format is invalid' })
    claimToken: string;

    @IsString()
    @IsIn([...ALLOWED_AMBIGUOUS_FAILURE_CODES], {
        message: 'failureCode must be an allowlisted ambiguous failure code',
    })
    failureCode: string;
}
