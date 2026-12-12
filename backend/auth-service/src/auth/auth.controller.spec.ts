import 'reflect-metadata';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { Reflector } from '@nestjs/core';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { ROLES_KEY } from './decorators/roles.decorator';
import { UserRole } from '../users/entities/user.entity';
import type { AuthenticatedRequest } from './interfaces/authenticated-request.interface';
import { ThrottlerModule } from '@nestjs/throttler';

describe('AuthController', () => {
  let controller: AuthController;

  const authService = {
    login: jest.fn(),
  };

  beforeEach(async () => {
    jest.resetAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      imports: [
        ThrottlerModule.forRoot([
          {
            name: 'default',
            ttl: 60_000,
            limit: 10,
          },
        ]),
      ],
      controllers: [AuthController],
      providers: [
        {
          provide: AuthService,
          useValue: authService,
        },
        {
          provide: JwtService,
          useValue: { verifyAsync: jest.fn() },
        },
        Reflector,
      ],
    }).compile();

    controller = module.get<AuthController>(AuthController);
  });

  it('login isteğini AuthService.login metoduna iletmeli', async () => {
    const dto: LoginDto = {
      email: 'user@example.com',
      password: 'Password123!',
    };
    const tokenResponse = {
      accessToken: 'jwt-token',
      tokenType: 'Bearer',
      expiresIn: 900,
    };

    authService.login.mockResolvedValue(tokenResponse);

    const result = await controller.login(dto);

    expect(authService.login).toHaveBeenCalledWith(dto);
    expect(result).toEqual(tokenResponse);
  });

  it('getProfile korumalı kullanıcı bilgisini döndürmeli', () => {
    const request = {
      user: {
        sub: 'user-1',
        email: 'user@example.com',
        role: UserRole.DEVELOPER,
      },
    } as AuthenticatedRequest;

    expect(controller.getProfile(request)).toEqual({
      message: 'Korumalı profile erişim başarılı',
      user: request.user,
    });
  });

  it('rol bazlı endpointler doğru mesaj ve @Roles metadata değerine sahip olmalı', () => {
    expect(controller.adminOnly()).toEqual({
      message: 'Admin alanına erişim başarılı',
    });
    expect(controller.developerOnly()).toEqual({
      message: 'Developer alanına erişim başarılı',
    });
    expect(controller.managerOnly()).toEqual({
      message: 'Manager alanına erişim başarılı',
    });

    expect(
      Reflect.getMetadata(ROLES_KEY, AuthController.prototype.adminOnly),
    ).toEqual([UserRole.ADMIN]);
    expect(
      Reflect.getMetadata(ROLES_KEY, AuthController.prototype.developerOnly),
    ).toEqual([UserRole.DEVELOPER]);
    expect(
      Reflect.getMetadata(ROLES_KEY, AuthController.prototype.managerOnly),
    ).toEqual([UserRole.MANAGER]);
  });

  describe('LoginDto validation', () => {
    it('geçerli login verisini kabul etmeli', async () => {
      const dto = plainToInstance(LoginDto, {
        email: 'user@example.com',
        password: 'Password123!',
      });

      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    });

    it('geçersiz e-posta ve boş şifreyi reddetmeli', async () => {
      const dto = plainToInstance(LoginDto, {
        email: 'not-an-email',
        password: '',
      });

      const errors = await validate(dto);
      const fields = errors.map((e) => e.property);

      expect(fields).toEqual(expect.arrayContaining(['email', 'password']));
    });
  });
});
