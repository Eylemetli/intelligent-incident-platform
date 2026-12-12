import { Test, TestingModule } from '@nestjs/testing';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';
import { CreateUserDto } from './dto/create-user.dto';
import { UserRole } from './entities/user.entity';
import { ThrottlerModule } from '@nestjs/throttler';

describe('UsersController', () => {
  let controller: UsersController;

  const usersService = {
    create: jest.fn(),
  };

  beforeEach(async () => {
    jest.resetAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      imports: [
        ThrottlerModule.forRoot([
          {
            name: 'default',
            ttl: 60_000,
            limit: 5,
          },
        ]),
      ],
      controllers: [UsersController],
      providers: [
        {
          provide: UsersService,
          useValue: usersService,
        },
      ],
    }).compile();

    controller = module.get<UsersController>(UsersController);
  });

  it('register isteğini UsersService.create metoduna iletmeli', async () => {
    const dto: CreateUserDto = {
      name: 'Ali Veli',
      email: 'ali@example.com',
      password: 'Password123!',
    };
    const expected = {
      id: '550e8400-e29b-41d4-a716-446655440000',
      name: 'Ali Veli',
      email: 'ali@example.com',
      role: UserRole.DEVELOPER,
      createdAt: new Date(),
    };

    usersService.create.mockResolvedValue(expected);

    const result = await controller.register(dto);

    expect(usersService.create).toHaveBeenCalledWith(dto);
    expect(result).toEqual(expected);
  });

  describe('CreateUserDto validation', () => {
    it('geçerli kayıt verisini kabul etmeli', async () => {
      const dto = plainToInstance(CreateUserDto, {
        name: 'Ali Veli',
        email: 'ali@example.com',
        password: 'Password123!',
      });

      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    });

    it('geçersiz e-posta, kısa ad ve kısa şifreyi reddetmeli', async () => {
      const dto = plainToInstance(CreateUserDto, {
        name: 'A',
        email: 'gecersiz-email',
        password: '123',
      });

      const errors = await validate(dto);
      const fields = errors.map((e) => e.property);

      expect(fields).toEqual(
        expect.arrayContaining(['name', 'email', 'password']),
      );
    });

    it('çok uzun ad ve çok uzun şifreyi reddetmeli', async () => {
      const dto = plainToInstance(CreateUserDto, {
        name: 'A'.repeat(101),
        email: 'valid@example.com',
        password: 'P'.repeat(129),
      });

      const errors = await validate(dto);
      const fields = errors.map((e) => e.property);

      expect(fields).toEqual(expect.arrayContaining(['name', 'password']));
    });
  });
});
