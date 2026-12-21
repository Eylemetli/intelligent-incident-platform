import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InternalServiceGuard } from './internal-service.guard';

describe('InternalServiceGuard', () => {
  const expectedKey = 'test-internal-service-key-1234';
  const configService = {
    getOrThrow: jest.fn(() => expectedKey),
  } as unknown as ConfigService;

  const guard = new InternalServiceGuard(configService);

  function createContext(headerValue?: string): ExecutionContext {
    return {
      switchToHttp: () => ({
        getRequest: () => ({
          header: (name: string) =>
            name.toLowerCase() === 'x-service-key' ? headerValue : undefined,
        }),
      }),
    } as unknown as ExecutionContext;
  }

  it('geçerli X-Service-Key ile erişime izin vermeli', () => {
    expect(guard.canActivate(createContext(expectedKey))).toBe(true);
  });

  it('eksik veya boş anahtarı reddetmeli', () => {
    expect(() => guard.canActivate(createContext(undefined))).toThrow(
      UnauthorizedException,
    );
    expect(() => guard.canActivate(createContext('   '))).toThrow(
      UnauthorizedException,
    );
  });

  it('virgülle ayrılmış çoklu anahtarı reddetmeli', () => {
    expect(() =>
      guard.canActivate(createContext(`${expectedKey}, ${expectedKey}`)),
    ).toThrow(UnauthorizedException);
  });

  it('farklı uzunlukta veya yanlış anahtarı reddetmeli', () => {
    expect(() => guard.canActivate(createContext('short-key'))).toThrow(
      UnauthorizedException,
    );
    expect(() =>
      guard.canActivate(createContext('wrong-internal-service-key-123')),
    ).toThrow(UnauthorizedException);
  });
});
