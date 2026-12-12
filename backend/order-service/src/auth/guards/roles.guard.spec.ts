import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RolesGuard } from './roles.guard';
import { UserRole } from '../enums/user-role.enum';
import { ROLES_KEY } from '../decorators/roles.decorator';
import type { AuthenticatedRequest } from '../interfaces/authenticated-request.interface';

describe('RolesGuard', () => {
  let guard: RolesGuard;

  const reflector = {
    getAllAndOverride: jest.fn(),
  };

  const handler = jest.fn();
  class TestController { }

  const createContext = (user?: AuthenticatedRequest['user']) =>
    ({
      getHandler: () => handler,
      getClass: () => TestController,
      switchToHttp: () => ({
        getRequest: () => ({ user }),
      }),
    }) as unknown as ExecutionContext;

  beforeEach(() => {
    jest.resetAllMocks();
    guard = new RolesGuard(reflector as unknown as Reflector);
  });

  it('gerekli rol yoksa veya boşsa izin vermeli', () => {
    reflector.getAllAndOverride.mockReturnValueOnce(undefined);
    expect(guard.canActivate(createContext())).toBe(true);

    reflector.getAllAndOverride.mockReturnValueOnce([]);
    expect(guard.canActivate(createContext())).toBe(true);
  });

  it('kullanıcı bilgisi yoksa erişimi engellemeli', () => {
    reflector.getAllAndOverride.mockReturnValue([
      UserRole.ADMIN,
      UserRole.MANAGER,
    ]);

    expect(() =>
      guard.canActivate(createContext()),
    ).toThrow(ForbiddenException);
  });

  it.each([
    UserRole.DEVELOPER,
    'unknown',
    'ADMIN',
    '',
  ])('%s rolünde erişimi engellemeli', (role) => {
    reflector.getAllAndOverride.mockReturnValue([
      UserRole.ADMIN,
      UserRole.MANAGER,
    ]);

    expect(() =>
      guard.canActivate(
        createContext({
          sub: 'u-1',
          email: 'user@example.com',
          role,
        }),
      ),
    ).toThrow(
      new ForbiddenException('Bu işlem için yetkiniz bulunmuyor'),
    );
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
      guard.canActivate(
        createContext({
          sub: 'u-2',
          email: 'user@example.com',
          role,
        }),
      ),
    ).toBe(true);
  });

  it('metadata bilgisini doğru kaynaklardan okumalı', () => {
    reflector.getAllAndOverride.mockReturnValue([
      UserRole.ADMIN,
    ]);

    guard.canActivate(
      createContext({
        sub: 'u-1',
        email: 'admin@example.com',
        role: UserRole.ADMIN,
      }),
    );

    expect(reflector.getAllAndOverride).toHaveBeenCalledWith(
      ROLES_KEY,
      [handler, TestController],
    );
  });

  it('metot seviyesindeki rol controller rolünden öncelikli olmalı', () => {
    class RoleTestController {
      confirm() { }
    }

    Reflect.defineMetadata(
      ROLES_KEY,
      [UserRole.ADMIN],
      RoleTestController,
    );

    Reflect.defineMetadata(
      ROLES_KEY,
      [UserRole.MANAGER],
      RoleTestController.prototype.confirm,
    );

    const realGuard = new RolesGuard(new Reflector());

    const makeContext = (role: UserRole) =>
      ({
        getHandler: () => RoleTestController.prototype.confirm,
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