import {
    CanActivate,
    ExecutionContext,
    ForbiddenException,
    Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY } from '../decorators/roles.decorator';
import { UserRole } from '../enums/user-role.enum';
import type {
    AuthenticatedRequest,
} from '../interfaces/authenticated-request.interface';

@Injectable()
export class RolesGuard implements CanActivate {
    constructor(
        private readonly reflector: Reflector,
    ) { }

    canActivate(context: ExecutionContext): boolean {
        // Endpoint veya controller üzerinde tanımlanan rolleri al.
        const requiredRoles =
            this.reflector.getAllAndOverride<UserRole[]>(
                ROLES_KEY,
                [context.getHandler(), context.getClass()],
            );

        // Rol kısıtlaması yoksa ek yetki kontrolü uygulama.
        if (!requiredRoles?.length) {
            return true;
        }

        const request = context
            .switchToHttp()
            .getRequest<AuthenticatedRequest>();

        const role = request.user?.role;

        // Kullanıcının gerekli rollerden birine sahip olduğunu doğrula.
        if (!role || !requiredRoles.some(
            (requiredRole) => requiredRole === role,
        )) {
            throw new ForbiddenException(
                'Bu işlem için yetkiniz bulunmuyor',
            );
        }

        return true;
    }
}