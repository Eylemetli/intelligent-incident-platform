import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RolesGuard } from './roles.guard';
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

  it('gerekli rol yoksa veya boşsa izin vermeli', () => {
    reflector.getAllAndOverride.mockReturnValueOnce(undefined);
    expect(guard.canActivate(createContext())).toBe(true);

    reflector.getAllAndOverride.mockReturnValueOnce([]);
    expect(guard.canActivate(createContext())).toBe(true);
  });

  it('kullanıcı veya rol bilgisi yoksa ForbiddenException fırlatmalı', () => {
    reflector.getAllAndOverride.mockReturnValue(['admin', 'manager']);

    expect(() => guard.canActivate(createContext(undefined))).toThrow(
      new ForbiddenException('Bu işlem için yetkiniz bulunmuyor'),
    );
  });

  it('yetkisiz rolde ForbiddenException fırlatmalı', () => {
    reflector.getAllAndOverride.mockReturnValue(['admin', 'manager']);

    expect(() =>
      guard.canActivate(
        createContext({
          sub: 'u-1',
          email: 'dev@example.com',
          role: 'developer',
        }),
      ),
    ).toThrow(new ForbiddenException('Bu işlem için yetkiniz bulunmuyor'));
  });

  it('yetkili rolde true dönmeli', () => {
    reflector.getAllAndOverride.mockReturnValue(['admin', 'manager']);

    expect(
      guard.canActivate(
        createContext({
          sub: 'u-2',
          email: 'admin@example.com',
          role: 'admin',
        }),
      ),
    ).toBe(true);
  });
});
