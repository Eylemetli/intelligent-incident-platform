import { Test, TestingModule } from '@nestjs/testing';
import { UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';
import { AuthService } from './auth.service';
import { UsersService } from '../users/users.service';
import { User, UserRole } from '../users/entities/user.entity';
import { ConfigService } from '@nestjs/config';

describe('AuthService', () => {
  let service: AuthService;

  const usersService = {
    findByEmail: jest.fn(),
  };

  const jwtService = {
    signAsync: jest.fn(),
  };

  const configService = {
    getOrThrow: jest.fn(),
  };

  beforeEach(async () => {
    jest.resetAllMocks();

    configService.getOrThrow.mockReturnValue(900);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        {
          provide: UsersService,
          useValue: usersService,
        },
        {
          provide: JwtService,
          useValue: jwtService,
        },
        {
          provide: ConfigService,
          useValue: configService,
        },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  it('geçerli kimlik bilgileriyle JWT token üretmeli ve payloada şifre eklememeli', async () => {
    const password = 'CorrectPassword123!';
    const passwordHash = await argon2.hash(password);
    const user = {
      id: '550e8400-e29b-41d4-a716-446655440000',
      email: 'dev@example.com',
      role: UserRole.DEVELOPER,
      passwordHash,
      isActive: true,
    } as User;

    usersService.findByEmail.mockResolvedValue(user);
    jwtService.signAsync.mockResolvedValue('signed.jwt.token');

    const result = await service.login({
      email: 'dev@example.com',
      password,
    });

    expect(usersService.findByEmail).toHaveBeenCalledWith('dev@example.com');
    expect(jwtService.signAsync).toHaveBeenCalledWith({
      sub: user.id,
      email: user.email,
      role: user.role,
    });
    expect(result).toEqual({
      accessToken: 'signed.jwt.token',
      tokenType: 'Bearer',
      expiresIn: 900,
    });
  });

  it('kullanıcı bulunamazsa UnauthorizedException fırlatmalı', async () => {
    usersService.findByEmail.mockResolvedValue(null);

    await expect(
      service.login({
        email: 'nonexistent@example.com',
        password: 'SomePassword123!',
      }),
    ).rejects.toThrow(
      new UnauthorizedException('E-posta veya şifre hatalı'),
    );

    expect(jwtService.signAsync).not.toHaveBeenCalled();
  });

  it('pasif kullanıcı giriş yapmaya çalışırsa UnauthorizedException fırlatmalı', async () => {
    const passwordHash = await argon2.hash('CorrectPassword123!');
    usersService.findByEmail.mockResolvedValue({
      id: '550e8400-e29b-41d4-a716-446655440000',
      email: 'inactive@example.com',
      role: UserRole.DEVELOPER,
      passwordHash,
      isActive: false,
    });

    await expect(
      service.login({
        email: 'inactive@example.com',
        password: 'CorrectPassword123!',
      }),
    ).rejects.toThrow(
      new UnauthorizedException('E-posta veya şifre hatalı'),
    );

    expect(jwtService.signAsync).not.toHaveBeenCalled();
  });

  it('yanlış şifre girildiğinde UnauthorizedException fırlatmalı', async () => {
    const passwordHash = await argon2.hash('CorrectPassword123!');
    usersService.findByEmail.mockResolvedValue({
      id: '550e8400-e29b-41d4-a716-446655440000',
      email: 'dev@example.com',
      role: UserRole.ADMIN,
      passwordHash,
      isActive: true,
    });

    await expect(
      service.login({
        email: 'dev@example.com',
        password: 'WrongPassword!',
      }),
    ).rejects.toThrow(
      new UnauthorizedException('E-posta veya şifre hatalı'),
    );

    expect(jwtService.signAsync).not.toHaveBeenCalled();
  });

  it('token süresini environment yapılandırmasından almalı', async () => {
    const password = 'CorrectPassword123!';
    const passwordHash = await argon2.hash(password);

    usersService.findByEmail.mockResolvedValue({
      id: '550e8400-e29b-41d4-a716-446655440000',
      email: 'dev@example.com',
      role: UserRole.DEVELOPER,
      passwordHash,
      isActive: true,
    });

    jwtService.signAsync.mockResolvedValue('signed.jwt.token');

    // Token süresinin değiştirildiği senaryo.
    configService.getOrThrow.mockReturnValue(1800);

    const result = await service.login({
      email: 'dev@example.com',
      password,
    });

    expect(configService.getOrThrow).toHaveBeenCalledWith(
      'JWT_EXPIRES_IN_SECONDS',
    );

    expect(result.expiresIn).toBe(1800);
  });
});
