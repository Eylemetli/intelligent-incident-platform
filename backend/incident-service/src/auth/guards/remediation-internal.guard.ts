import {
    CanActivate,
    ExecutionContext,
    Injectable,
    UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';

const CONTROL_CHAR_REGEX = /[\x00-\x1f\x7f]/;

@Injectable()
export class RemediationInternalGuard implements CanActivate {
    constructor(private readonly configService: ConfigService) {}

    canActivate(context: ExecutionContext): boolean {
        const request = context.switchToHttp().getRequest<Request>();

        if (Array.isArray(request.rawHeaders)) {
            let count = 0;
            for (let i = 0; i < request.rawHeaders.length; i += 2) {
                if (request.rawHeaders[i]?.toLowerCase() === 'x-remediation-service-key') {
                    count++;
                }
            }
            if (count > 1) {
                throw new UnauthorizedException('Geçersiz remediation servis anahtarı');
            }
        }

        const rawHeader = request.headers?.['x-remediation-service-key'];
        if (
            typeof rawHeader !== 'string' ||
            rawHeader.length === 0 ||
            rawHeader.trim().length === 0 ||
            rawHeader !== rawHeader.trim() ||
            rawHeader.includes(',') ||
            CONTROL_CHAR_REGEX.test(rawHeader)
        ) {
            throw new UnauthorizedException('Geçersiz remediation servis anahtarı');
        }

        const expectedKey = this.configService.get<string>('REMEDIATION_SERVICE_KEY');
        const internalKey = this.configService.get<string>('INTERNAL_SERVICE_KEY');
        const jwtSecret = this.configService.get<string>('JWT_SECRET');

        if (
            typeof expectedKey !== 'string' ||
            expectedKey.length < 32 ||
            expectedKey !== expectedKey.trim() ||
            expectedKey.includes(',') ||
            CONTROL_CHAR_REGEX.test(expectedKey) ||
            (typeof internalKey === 'string' && expectedKey === internalKey) ||
            (typeof jwtSecret === 'string' && expectedKey === jwtSecret)
        ) {
            throw new UnauthorizedException('Geçersiz remediation servis anahtarı');
        }

        const providedBuf = Buffer.from(rawHeader, 'utf8');
        const expectedBuf = Buffer.from(expectedKey, 'utf8');
        if (providedBuf.length !== expectedBuf.length || !timingSafeEqual(providedBuf, expectedBuf)) {
            throw new UnauthorizedException('Geçersiz remediation servis anahtarı');
        }

        return true;
    }
}
