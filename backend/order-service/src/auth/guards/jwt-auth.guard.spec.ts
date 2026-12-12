import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { JwtAuthGuard } from './jwt-auth.guard';
import type { AuthenticatedRequest } from '../interfaces/authenticated-request.interface';

describe('JwtAuthGuard', () => {
  let guard: JwtAuthGuard;
  let jwtService: JwtService;

  const createContext = (
    authorization?: string,
  ): { context: ExecutionContext; request: AuthenticatedRequest } => {
    const request = {
      headers: authorization ? { authorization } : {},
    } as unknown as AuthenticatedRequest;

    const context = {
      switchToHttp: () => ({
        getRequest: () => request,
      }),
    } as unknown as ExecutionContext;

    return { context, request };
  };

  beforeEach(() => {
    jwtService = new JwtService({
      secret: 'order-test-secret',
      signOptions: { algorithm: 'HS256', expiresIn: 900 },
      verifyOptions: { algorithms: ['HS256'] },
    });
    guard = new JwtAuthGuard(jwtService);
  });

  it('Authorization header eksik veya Bearer değilse UnauthorizedException fırlatmalı', async () => {
    await expect(
      guard.canActivate(createContext().context),
    ).rejects.toThrow(
      new UnauthorizedException('Token bulunamadı'),
    );

    await expect(
      guard.canActivate(createContext('Basic abc').context),
    ).rejects.toThrow(
      new UnauthorizedException('Geçersiz token formatı'),
    );

    await expect(
      guard.canActivate(createContext('Bearer   ').context),
    ).rejects.toThrow(
      new UnauthorizedException('Geçersiz token formatı'),
    );
  });

  it('geçersiz veya süresi dolmuş token ile UnauthorizedException fırlatmalı', async () => {
    const wrongJwt = new JwtService({ secret: 'other-secret' });
    const invalidToken = await wrongJwt.signAsync({
      sub: 'user-1',
      email: 'a@b.com',
      role: 'developer',
    });

    await expect(
      guard.canActivate(createContext(`Bearer ${invalidToken}`).context),
    ).rejects.toThrow(
      new UnauthorizedException('Geçersiz veya süresi dolmuş token'),
    );

    const expiredToken = await jwtService.signAsync(
      { sub: 'user-1', email: 'a@b.com', role: 'developer' },
      { expiresIn: -5 },
    );

    await expect(
      guard.canActivate(createContext(`Bearer ${expiredToken}`).context),
    ).rejects.toThrow(
      new UnauthorizedException('Geçersiz veya süresi dolmuş token'),
    );
  });

  it('geçerli token ile request.user alanını set etmeli', async () => {
    const token = await jwtService.signAsync({
      sub: 'user-1',
      email: 'order@example.com',
      role: 'admin',
    });

    const { context, request } = createContext(`Bearer ${token}`);

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.user).toEqual(
      expect.objectContaining({
        sub: 'user-1',
        email: 'order@example.com',
        role: 'admin',
      }),
    );
  });
});
