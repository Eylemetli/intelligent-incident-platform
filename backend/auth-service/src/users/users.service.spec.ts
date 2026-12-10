import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ConflictException } from '@nestjs/common';
import * as argon2 from 'argon2';
import { UsersService } from './users.service';
import { User, UserRole } from './entities/user.entity';

describe('UsersService', () => {
  let service: UsersService;

  const repository = {
    findOne: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
  };

  beforeEach(async () => {
    jest.resetAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UsersService,
        {
          provide: getRepositoryToken(User),
          useValue: repository,
        },
      ],
    }).compile();

    service = module.get<UsersService>(UsersService);
  });

  describe('create', () => {
    const dto = {
      name: '  Eylem Test  ',
      email: '  Eylem.Test@Example.COM  ',
      password: 'StrongPassword123!',
    };

    it('yeni kullanıcıyı normalize edilmiş alanlar ve argon2 hash ile oluşturmalı', async () => {
      repository.findOne.mockResolvedValue(null);
      repository.create.mockImplementation((input) => input);

      const createdAt = new Date('2026-12-10T10:00:00.000Z');
      repository.save.mockImplementation(async (user) => ({
        id: '550e8400-e29b-41d4-a716-446655440000',
        ...user,
        role: UserRole.DEVELOPER,
        isActive: true,
        createdAt,
        updatedAt: createdAt,
      }));

      const result = await service.create(dto);

      expect(repository.findOne).toHaveBeenCalledWith({
        where: { email: 'eylem.test@example.com' },
      });

      const createPayload = repository.create.mock.calls[0][0] as {
        name: string;
        email: string;
        passwordHash: string;
      };

      expect(createPayload.name).toBe('Eylem Test');
      expect(createPayload.email).toBe('eylem.test@example.com');
      expect(createPayload.passwordHash).not.toBe(dto.password);
      expect(createPayload.passwordHash).toMatch(/^\$argon2/);
      expect(
        await argon2.verify(createPayload.passwordHash, dto.password),
      ).toBe(true);

      expect(result).toEqual({
        id: '550e8400-e29b-41d4-a716-446655440000',
        name: 'Eylem Test',
        email: 'eylem.test@example.com',
        role: UserRole.DEVELOPER,
        createdAt,
      });
      expect(result).not.toHaveProperty('passwordHash');
    });

    it('aynı e-posta zaten kayıtlıysa ConflictException fırlatmalı', async () => {
      repository.findOne.mockResolvedValue({
        id: 'existing-user-id',
        email: 'eylem.test@example.com',
      });

      await expect(service.create(dto)).rejects.toThrow(
        new ConflictException('Bu e-posta zaten kayıtlı'),
      );

      expect(repository.create).not.toHaveBeenCalled();
      expect(repository.save).not.toHaveBeenCalled();
    });

    it('eşzamanlı kayıt sırasında PostgreSQL 23505 hatasında ConflictException fırlatmalı', async () => {
      repository.findOne.mockResolvedValue(null);
      repository.create.mockImplementation((input) => input);
      repository.save.mockRejectedValue({ code: '23505' });

      await expect(service.create(dto)).rejects.toThrow(
        new ConflictException('Bu e-posta zaten kayıtlı'),
      );
    });

    it('beklenmeyen veritabanı hatalarını olduğu gibi fırlatmalı', async () => {
      const dbError = new Error('Connection terminated unexpectedly');
      repository.findOne.mockResolvedValue(null);
      repository.create.mockImplementation((input) => input);
      repository.save.mockRejectedValue(dbError);

      await expect(service.create(dto)).rejects.toBe(dbError);
    });
  });

  describe('findByEmail', () => {
    it('e-postayı trim ve lowercase yaparak aramalı', async () => {
      const user = {
        id: '550e8400-e29b-41d4-a716-446655440000',
        email: 'user@example.com',
      } as User;

      repository.findOne.mockResolvedValue(user);

      const result = await service.findByEmail('  USER@Example.com ');

      expect(repository.findOne).toHaveBeenCalledWith({
        where: { email: 'user@example.com' },
      });
      expect(result).toBe(user);
    });

    it('kullanıcı bulunamazsa null döndürmeli', async () => {
      repository.findOne.mockResolvedValue(null);

      const result = await service.findByEmail('missing@example.com');

      expect(result).toBeNull();
    });
  });
});
