import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RolesGuard } from './roles.guard';
import { UserRole } from '../../users/entities/user.entity';
import type { AuthenticatedRequest } from '../interfaces/authenticated-request.interface';

describe('RolesGuard', () => {
  let guard: RolesGuard;
  const reflector = {
    getAllAndOverride: jest.fn(),
  };

  const createContext = (user?: AuthenticatedRequest['user']) =>
    ({
      getHandler: jest.fn(),
      getClass: jest.fn(),
      switchToHttp: () => ({
        getRequest: () => ({ user }),
      }),
    }) as unknown as ExecutionContext;

  beforeEach(() => {
    jest.resetAllMocks();
    guard = new RolesGuard(reflector as unknown as Reflector);
  });

  it('rol metadata tanımlı değilse veya boşsa erişime izin vermeli', () => {
    reflector.getAllAndOverride.mockReturnValueOnce(undefined);
    expect(guard.canActivate(createContext())).toBe(true);

    reflector.getAllAndOverride.mockReturnValueOnce([]);
    expect(guard.canActivate(createContext())).toBe(true);
  });

  it('request.user yoksa ForbiddenException fırlatmalı', () => {
    reflector.getAllAndOverride.mockReturnValue([UserRole.ADMIN]);

    expect(() => guard.canActivate(createContext(undefined))).toThrow(
      new ForbiddenException('Bu işlem için yetkiniz yok'),
    );
  });

  it('kullanıcının rolü yeterli değilse ForbiddenException fırlatmalı', () => {
    reflector.getAllAndOverride.mockReturnValue([UserRole.ADMIN]);

    expect(() =>
      guard.canActivate(
        createContext({
          sub: 'u-1',
          email: 'dev@example.com',
          role: UserRole.DEVELOPER,
        }),
      ),
    ).toThrow(new ForbiddenException('Bu işlem için yetkiniz yok'));
  });

  it('kullanıcının rolü izin verilen roller arasındaysa true dönmeli', () => {
    reflector.getAllAndOverride.mockReturnValue([
      UserRole.ADMIN,
      UserRole.MANAGER,
    ]);

    expect(
      guard.canActivate(
        createContext({
          sub: 'u-2',
          email: 'mgr@example.com',
          role: UserRole.MANAGER,
        }),
      ),
    ).toBe(true);
  });
});
