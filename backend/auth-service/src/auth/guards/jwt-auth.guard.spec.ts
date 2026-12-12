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
      secret: 'test-jwt-secret',
      signOptions: { expiresIn: 900, algorithm: 'HS256' },
    });
    guard = new JwtAuthGuard(jwtService);
  });

  it('Authorization header eksikse UnauthorizedException fırlatmalı', async () => {
    const { context } = createContext();

    await expect(guard.canActivate(context)).rejects.toThrow(
      new UnauthorizedException('Token bulunamadı'),
    );
  });

  it('Bearer dışında bir şema veya boş token gönderilirse UnauthorizedException fırlatmalı', async () => {
    const { context: basicCtx } = createContext('Basic abc123');

    await expect(guard.canActivate(basicCtx)).rejects.toThrow(
      new UnauthorizedException('Geçersiz token formatı'),
    );

    const { context: emptyBearerCtx } = createContext('Bearer ');

    await expect(guard.canActivate(emptyBearerCtx)).rejects.toThrow(
      new UnauthorizedException('Geçersiz token formatı'),
    );
  });

  it('geçersiz imzalı token ile UnauthorizedException fırlatmalı', async () => {
    const wrongSecretJwt = new JwtService({ secret: 'wrong-secret' });
    const token = await wrongSecretJwt.signAsync({
      sub: 'user-1',
      email: 'a@b.com',
      role: 'developer',
    });

    const { context } = createContext(`Bearer ${token}`);

    await expect(guard.canActivate(context)).rejects.toThrow(
      new UnauthorizedException('Geçersiz veya süresi dolmuş token'),
    );
  });

  it('süresi dolmuş token ile UnauthorizedException fırlatmalı', async () => {
    const expiredToken = await jwtService.signAsync(
      { sub: 'user-1', email: 'a@b.com', role: 'developer' },
      { expiresIn: -10 },
    );

    const { context } = createContext(`Bearer ${expiredToken}`);

    await expect(guard.canActivate(context)).rejects.toThrow(
      new UnauthorizedException('Geçersiz veya süresi dolmuş token'),
    );
  });

  it('geçerli token ile request.user alanını doldurmalı ve true dönmeli', async () => {
    const token = await jwtService.signAsync({
      sub: 'user-1',
      email: 'dev@example.com',
      role: 'developer',
    });

    const { context, request } = createContext(`Bearer ${token}`);

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.user).toEqual(
      expect.objectContaining({
        sub: 'user-1',
        email: 'dev@example.com',
        role: 'developer',
      }),
    );
  });
});
