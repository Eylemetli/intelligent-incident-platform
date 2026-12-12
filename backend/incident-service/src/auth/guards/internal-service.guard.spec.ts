import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { InternalServiceGuard } from './internal-service.guard';

describe('InternalServiceGuard', () => {
  let guard: InternalServiceGuard;

  const configService = {
    getOrThrow: jest.fn(),
  };

  const createContext = (serviceKey?: string): ExecutionContext =>
    ({
      switchToHttp: () => ({
        getRequest: () =>
          ({
            header: (name: string) =>
              name.toLowerCase() === 'x-service-key' ? serviceKey : undefined,
          }) as unknown as Request,
      }),
    }) as unknown as ExecutionContext;

  beforeEach(() => {
    jest.resetAllMocks();
    configService.getOrThrow.mockReturnValue('super-secret-internal-key');
    guard = new InternalServiceGuard(
      configService as unknown as ConfigService,
    );
  });

  it('x-service-key header yoksa UnauthorizedException fırlatmalı', () => {
    expect(() => guard.canActivate(createContext(undefined))).toThrow(
      new UnauthorizedException('Geçersiz servis anahtarı'),
    );
  });

  it('farklı uzunlukta servis anahtarı ile UnauthorizedException fırlatmalı', () => {
    expect(() => guard.canActivate(createContext('short-key'))).toThrow(
      new UnauthorizedException('Geçersiz servis anahtarı'),
    );
  });

  it('aynı uzunlukta ancak yanlış servis anahtarı ile UnauthorizedException fırlatmalı', () => {
    expect(() =>
      guard.canActivate(createContext('super-secret-internal-kez')),
    ).toThrow(new UnauthorizedException('Geçersiz servis anahtarı'));
  });

  it('geçerli servis anahtarı ile true dönmeli', () => {
    expect(guard.canActivate(createContext('super-secret-internal-key'))).toBe(
      true,
    );
    expect(configService.getOrThrow).toHaveBeenCalledWith(
      'INTERNAL_SERVICE_KEY',
    );
  });

  it.each([
    '',
    '   ',
    'super-secret-internal-key, wrong-key',
    'super-secret-internal-key, super-secret-internal-key',
    ' super-secret-internal-key',
    'super-secret-internal-key ',
  ])('geçersiz header değerini reddetmeli: "%s"', (key) => {
    expect(() =>
      guard.canActivate(createContext(key)),
    ).toThrow(
      new UnauthorizedException('Geçersiz servis anahtarı'),
    );
  });
});
