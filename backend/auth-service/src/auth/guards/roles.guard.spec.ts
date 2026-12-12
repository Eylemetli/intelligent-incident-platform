import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RolesGuard } from './roles.guard';
import { UserRole } from '../../users/entities/user.entity';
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

    guard = new RolesGuard(
      reflector as unknown as Reflector,
    );
  });

  it('rol metadata tanımlı değilse erişime izin vermeli', () => {
    reflector.getAllAndOverride.mockReturnValue(undefined);

    expect(guard.canActivate(createContext())).toBe(true);
  });

  it('rol listesi boşsa erişime izin vermeli', () => {
    reflector.getAllAndOverride.mockReturnValue([]);

    expect(guard.canActivate(createContext())).toBe(true);
  });

  it('request.user yoksa erişimi engellemeli', () => {
    reflector.getAllAndOverride.mockReturnValue([
      UserRole.ADMIN,
    ]);

    expect(() =>
      guard.canActivate(createContext()),
    ).toThrow(
      new ForbiddenException(
        'Bu işlem için yetkiniz bulunmuyor',
      ),
    );
  });

  it.each([
    UserRole.ADMIN,
    UserRole.MANAGER,
    UserRole.DEVELOPER,
  ])('%s rolüne kendi yetkili alanında izin vermeli', (role) => {
    reflector.getAllAndOverride.mockReturnValue([role]);

    expect(
      guard.canActivate(
        createContext({
          sub: 'u-1',
          email: 'user@example.com',
          role,
        }),
      ),
    ).toBe(true);
  });

  it.each([
    UserRole.DEVELOPER,
    UserRole.MANAGER,
    'unknown',
    'ADMIN',
    '',
  ])('%s rolünün admin alanına erişimini engellemeli', (role) => {
    reflector.getAllAndOverride.mockReturnValue([
      UserRole.ADMIN,
    ]);

    expect(() =>
      guard.canActivate(
        createContext({
          sub: 'u-2',
          email: 'user@example.com',
          role,
        }),
      ),
    ).toThrow(
      new ForbiddenException(
        'Bu işlem için yetkiniz bulunmuyor',
      ),
    );
  });

  it('birden fazla izin verilen rolü desteklemeli', () => {
    reflector.getAllAndOverride.mockReturnValue([
      UserRole.ADMIN,
      UserRole.MANAGER,
    ]);

    expect(
      guard.canActivate(
        createContext({
          sub: 'u-3',
          email: 'manager@example.com',
          role: UserRole.MANAGER,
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

  it('metot metadata bilgisi controller metadata bilgisinden öncelikli olmalı', () => {
    class RoleTestController {
      protectedMethod() { }
    }

    Reflect.defineMetadata(
      ROLES_KEY,
      [UserRole.ADMIN],
      RoleTestController,
    );

    Reflect.defineMetadata(
      ROLES_KEY,
      [UserRole.MANAGER],
      RoleTestController.prototype.protectedMethod,
    );

    const realGuard = new RolesGuard(new Reflector());

    const makeContext = (role: UserRole) =>
      ({
        getHandler: () =>
          RoleTestController.prototype.protectedMethod,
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