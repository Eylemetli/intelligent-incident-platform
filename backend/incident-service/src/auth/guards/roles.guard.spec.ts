import {
    ForbiddenException,
    ExecutionContext,
} from '@nestjs/common';

import { Reflector } from '@nestjs/core';
import { RolesGuard } from './roles.guard';
import { UserRole } from '../enums/user-role.enum';
import { ROLES_KEY } from '../decorators/roles.decorator';

describe('RolesGuard', () => {
    let guard: RolesGuard;

    const reflector = {
        getAllAndOverride: jest.fn(),
    };

    const handler = jest.fn();
    class TestController { }

    const createContext = (role?: string) =>
        ({
            getHandler: () => handler,
            getClass: () => TestController,
            switchToHttp: () => ({
                getRequest: () => ({
                    user: role === undefined
                        ? undefined
                        : { role },
                }),
            }),
        }) as unknown as ExecutionContext;

    beforeEach(() => {
        jest.resetAllMocks();

        guard = new RolesGuard(
            reflector as unknown as Reflector,
        );
    });

    it('rol kısıtlaması yoksa izin vermeli', () => {
        reflector.getAllAndOverride.mockReturnValue(undefined);

        expect(
            guard.canActivate(createContext(UserRole.DEVELOPER)),
        ).toBe(true);
    });

    it('rol listesi boşsa izin vermeli', () => {
        reflector.getAllAndOverride.mockReturnValue([]);

        expect(
            guard.canActivate(createContext(UserRole.DEVELOPER)),
        ).toBe(true);
    });

    it.each([
        UserRole.ADMIN,
        UserRole.MANAGER,
    ])('%s rolüne izin vermeli', (role) => {
        reflector.getAllAndOverride.mockReturnValue([
            UserRole.ADMIN,
            UserRole.MANAGER,
        ]);

        expect(
            guard.canActivate(createContext(role)),
        ).toBe(true);
    });

    it.each([
        UserRole.DEVELOPER,
        'unknown',
        'ADMIN',
        '',
    ])('%s rolünün yetkisiz erişimini engellemeli', (role) => {
        reflector.getAllAndOverride.mockReturnValue([
            UserRole.ADMIN,
            UserRole.MANAGER,
        ]);

        expect(() =>
            guard.canActivate(createContext(role)),
        ).toThrow(ForbiddenException);
    });

    it('kullanıcı bilgisi yoksa erişimi engellemeli', () => {
        reflector.getAllAndOverride.mockReturnValue([
            UserRole.ADMIN,
        ]);

        expect(() =>
            guard.canActivate(createContext()),
        ).toThrow(ForbiddenException);
    });

    it('developer okuma yetkisine sahipse izin vermeli', () => {
        reflector.getAllAndOverride.mockReturnValue([
            UserRole.ADMIN,
            UserRole.MANAGER,
            UserRole.DEVELOPER,
        ]);

        expect(
            guard.canActivate(createContext(UserRole.DEVELOPER)),
        ).toBe(true);
    });

    it('metadata bilgisini doğru kaynaklardan okumalı', () => {
        reflector.getAllAndOverride.mockReturnValue([
            UserRole.ADMIN,
        ]);

        guard.canActivate(createContext(UserRole.ADMIN));

        expect(reflector.getAllAndOverride).toHaveBeenCalledWith(
            ROLES_KEY,
            [handler, TestController],
        );
    });

    it('metot seviyesindeki rol controller rolünden öncelikli olmalı', () => {
        class RoleTestController {
            updateStatus() { }
        }

        Reflect.defineMetadata(
            ROLES_KEY,
            [UserRole.ADMIN],
            RoleTestController,
        );

        Reflect.defineMetadata(
            ROLES_KEY,
            [UserRole.MANAGER],
            RoleTestController.prototype.updateStatus,
        );

        const realGuard = new RolesGuard(new Reflector());

        const makeContext = (role: UserRole) =>
            ({
                getHandler: () =>
                    RoleTestController.prototype.updateStatus,
                getClass: () => RoleTestController,
                switchToHttp: () => ({
                    getRequest: () => ({
                        user: { role },
                    }),
                }),
            }) as unknown as ExecutionContext;

        expect(
            realGuard.canActivate(makeContext(UserRole.MANAGER)),
        ).toBe(true);

        expect(() =>
            realGuard.canActivate(makeContext(UserRole.ADMIN)),
        ).toThrow(ForbiddenException);
    });
});