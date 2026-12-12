import {
    CanActivate,
    ExecutionContext,
    ForbiddenException,
    Injectable,
} from '@nestjs/common';

import { Reflector } from '@nestjs/core';
import { ROLES_KEY } from '../decorators/roles.decorator';
import { UserRole } from '../../users/entities/user.entity';

import type {
    AuthenticatedRequest,
} from '../interfaces/authenticated-request.interface';

@Injectable()
export class RolesGuard implements CanActivate {
    constructor(
        private readonly reflector: Reflector,
    ) { }

    canActivate(context: ExecutionContext): boolean {
        const requiredRoles =
            this.reflector.getAllAndOverride<UserRole[]>(
                ROLES_KEY,
                [context.getHandler(), context.getClass()],
            );

        // Ek rol kısıtlaması bulunmuyorsa izin ver.
        if (!requiredRoles?.length) {
            return true;
        }

        const request = context
            .switchToHttp()
            .getRequest<AuthenticatedRequest>();

        const role = request.user?.role;

        // Kullanıcının rolünü izin verilen rollerle karşılaştır.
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