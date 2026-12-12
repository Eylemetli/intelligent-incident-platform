import {
    ExecutionContext,
    ForbiddenException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RolesGuard } from './roles.guard';
import { UserRole } from '../enums/user-role.enum';
import { ROLES_KEY } from '../decorators/roles.decorator';

describe('RolesGuard', () => {
    let guard: RolesGuard;

    const reflector = new Reflector();

    const handler = jest.fn();
    class TestController { }

    const makeContext = (role?: string) =>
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
        jest.restoreAllMocks();
        guard = new RolesGuard(reflector);
    });

    it('guard oluşturulabilmeli', () => {
        expect(guard).toBeDefined();
    });

    it('rol metadata bilgisi yoksa erişime izin vermeli', () => {
        jest.spyOn(reflector, 'getAllAndOverride')
            .mockReturnValue(undefined);

        expect(
            guard.canActivate(makeContext(UserRole.DEVELOPER)),
        ).toBe(true);
    });

    it('rol listesi boşsa erişime izin vermeli', () => {
        jest.spyOn(reflector, 'getAllAndOverride')
            .mockReturnValue([]);

        expect(
            guard.canActivate(makeContext(UserRole.DEVELOPER)),
        ).toBe(true);
    });

    it.each([UserRole.ADMIN, UserRole.MANAGER])(
        '%s rolüne erişim izni vermeli',
        (role) => {
            jest.spyOn(reflector, 'getAllAndOverride')
                .mockReturnValue([
                    UserRole.ADMIN,
                    UserRole.MANAGER,
                ]);

            expect(
                guard.canActivate(makeContext(role)),
            ).toBe(true);
        },
    );

    it.each([
        UserRole.DEVELOPER,
        'unknown',
        'ADMIN',
        '',
    ])(
        '%s rolü için ForbiddenException fırlatmalı',
        (role) => {
            jest.spyOn(reflector, 'getAllAndOverride')
                .mockReturnValue([
                    UserRole.ADMIN,
                    UserRole.MANAGER,
                ]);

            expect(() =>
                guard.canActivate(makeContext(role)),
            ).toThrow(ForbiddenException);
        },
    );

    it('kullanıcı bilgisi yoksa erişimi engellemeli', () => {
        jest.spyOn(reflector, 'getAllAndOverride')
            .mockReturnValue([UserRole.ADMIN]);

        expect(() =>
            guard.canActivate(makeContext()),
        ).toThrow(ForbiddenException);
    });

    it('rol metadata bilgisini doğru kaynaklardan okumalı', () => {
        const reflectorSpy = jest
            .spyOn(reflector, 'getAllAndOverride')
            .mockReturnValue([UserRole.ADMIN]);

        guard.canActivate(makeContext(UserRole.ADMIN));

        expect(reflectorSpy).toHaveBeenCalledWith(
            ROLES_KEY,
            [handler, TestController],
        );
    });

    it('metot seviyesindeki rol controller rolünü geçersiz kılmalı', () => {
        class RoleTestController {
            process() { }
        }

        Reflect.defineMetadata(
            ROLES_KEY,
            [UserRole.ADMIN],
            RoleTestController,
        );

        Reflect.defineMetadata(
            ROLES_KEY,
            [UserRole.MANAGER],
            RoleTestController.prototype.process,
        );

        const makeOverrideContext = (role: UserRole) =>
            ({
                getHandler: () =>
                    RoleTestController.prototype.process,
                getClass: () => RoleTestController,
                switchToHttp: () => ({
                    getRequest: () => ({
                        user: { role },
                    }),
                }),
            }) as unknown as ExecutionContext;

        expect(
            guard.canActivate(
                makeOverrideContext(UserRole.MANAGER),
            ),
        ).toBe(true);

        expect(() =>
            guard.canActivate(
                makeOverrideContext(UserRole.ADMIN),
            ),
        ).toThrow(ForbiddenException);
    });
});