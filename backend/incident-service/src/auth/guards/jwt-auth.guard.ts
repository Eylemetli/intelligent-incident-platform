import {
    CanActivate,
    ExecutionContext,
    Injectable,
    UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type {
    AuthenticatedRequest,
    JwtPayload,
} from '../interfaces/authenticated-request.interface';

const ALLOWED_ROLES = ['admin', 'developer', 'manager'];

@Injectable()
export class JwtAuthGuard implements CanActivate {
    constructor(private readonly jwtService: JwtService) { }

    async canActivate(context: ExecutionContext): Promise<boolean> {
        const request = context
            .switchToHttp()
            .getRequest<AuthenticatedRequest>();

        const authorization = request.headers.authorization;

        if (!authorization) {
            throw new UnauthorizedException('Token bulunamadı');
        }

        const [type, token, ...extra] = authorization.split(' ');

        // Bearer formatı dışında kalan istekleri reddet.
        if (type !== 'Bearer' || !token || extra.length > 0) {
            throw new UnauthorizedException('Geçersiz token formatı');
        }

        try {
            // JWT imzasını, algoritmasını ve geçerlilik süresini doğrula.
            const payload = await this.jwtService.verifyAsync<JwtPayload>(
                token,
                { algorithms: ['HS256'] },
            );

            // Zorunlu token alanlarını ve veri tiplerini kontrol et.
            if (
                typeof payload.sub !== 'string' ||
                !payload.sub.trim() ||
                typeof payload.email !== 'string' ||
                !payload.email.trim() ||
                typeof payload.role !== 'string' ||
                !ALLOWED_ROLES.includes(payload.role) ||
                typeof payload.exp !== 'number' ||
                !Number.isFinite(payload.exp) ||
                payload.exp <= Math.floor(Date.now() / 1000)
            ) {
                throw new UnauthorizedException('Geçersiz token içeriği');
            }

            request.user = payload;

            return true;
        } catch {
            throw new UnauthorizedException(
                'Geçersiz veya süresi dolmuş token',
            );
        }
    }
}