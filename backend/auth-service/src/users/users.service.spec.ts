import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ConflictException } from '@nestjs/common';
import * as argon2 from 'argon2';
import { UsersService } from './users.service';
import { User, UserRole } from './entities/user.entity';

describe('UsersService', () => {
  let service: UsersService;

  const queryBuilder = {
    addSelect: jest.fn(),
    where: jest.fn(),
    getOne: jest.fn(),
  };

  const repository = {
    findOne: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
    createQueryBuilder: jest.fn(),
  };

  beforeEach(async () => {
    jest.resetAllMocks();

    // QueryBuilder zincirini taklit et.
    queryBuilder.addSelect.mockReturnThis();
    queryBuilder.where.mockReturnThis();

    repository.createQueryBuilder.mockReturnValue(queryBuilder);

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
      // Algoritmayı ve güvenlik parametrelerini doğrula.
      // Algoritmayı ve sürümünü doğrula.
      expect(createPayload.name).toBe('Eylem Test');
      expect(createPayload.email).toBe('eylem.test@example.com');
      expect(createPayload.passwordHash).not.toBe(dto.password);

      // Algoritmayı ve sürümünü doğrula.
      expect(createPayload.passwordHash).toMatch(
        /^\$argon2id\$v=19\$/,
      );

      // Parametreleri sıralamadan bağımsız olarak doğrula.
      const hashParameters = Object.fromEntries(
        createPayload.passwordHash
          .split('$')[3]
          .split(',')
          .map((parameter) => parameter.split('=')),
      );

      expect(hashParameters).toEqual({
        m: '65536',
        t: '3',
        p: '4',
      });

      // Hash çıktısının 32 bayt olduğunu doğrula.
      const hashParts = createPayload.passwordHash.split('$');

      expect(Buffer.from(hashParts[5], 'base64').length).toBe(32);

      // Doğru şifreyi doğrula.
      expect(
        await argon2.verify(createPayload.passwordHash, dto.password),
      ).toBe(true);

      // Yanlış şifrenin reddedildiğini doğrula.
      expect(
        await argon2.verify(
          createPayload.passwordHash,
          'WrongPassword123!',
        ),
      ).toBe(false);

      // Kullanıcı oluşturma sonucunu doğrula.
      expect(result).toEqual({
        id: '550e8400-e29b-41d4-a716-446655440000',
        name: 'Eylem Test',
        email: 'eylem.test@example.com',
        role: UserRole.DEVELOPER,
        createdAt,
      });

      // Hassas bilgilerin API cevabında bulunmadığını doğrula.
      expect(result).not.toHaveProperty('passwordHash');
      expect(result).not.toHaveProperty('password');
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

    it('aynı şifre için farklı salt ve hash üretmeli', async () => {
      repository.findOne.mockResolvedValue(null);
      repository.create.mockImplementation((input) => input);

      repository.save.mockImplementation(async (user) => ({
        ...user,
        role: UserRole.DEVELOPER,
        createdAt: new Date(),
      }));

      await service.create({
        ...dto,
        email: 'first@example.com',
      });

      await service.create({
        ...dto,
        email: 'second@example.com',
      });

      const firstHash =
        repository.create.mock.calls[0][0].passwordHash;

      const secondHash =
        repository.create.mock.calls[1][0].passwordHash;

      // Aynı şifre için farklı hash üretilmeli.
      expect(firstHash).not.toBe(secondHash);

      // Salt değerleri farklı olmalı.
      const firstSalt = firstHash.split('$')[4];
      const secondSalt = secondHash.split('$')[4];

      expect(firstSalt).not.toBe(secondSalt);

      // Her iki hash de orijinal şifreyle doğrulanabilmeli.
      expect(await argon2.verify(firstHash, dto.password)).toBe(true);
      expect(await argon2.verify(secondHash, dto.password)).toBe(true);
    });
  });

  describe('findByEmail', () => {
    it('e-postayı normalize ederek passwordHash alanıyla birlikte aramalı', async () => {
      const user = {
        id: '550e8400-e29b-41d4-a716-446655440000',
        email: 'user@example.com',
        passwordHash: 'test-password-hash',
      } as User;

      queryBuilder.getOne.mockResolvedValue(user);

      const result = await service.findByEmail('  USER@Example.com ');

      expect(repository.createQueryBuilder)
        .toHaveBeenCalledWith('user');

      // Gizlenen şifre hashinin login sorgusuna eklendiğini doğrula.
      expect(queryBuilder.addSelect)
        .toHaveBeenCalledWith('user.passwordHash');

      expect(queryBuilder.where).toHaveBeenCalledWith(
        'user.email = :email',
        { email: 'user@example.com' },
      );

      expect(queryBuilder.getOne).toHaveBeenCalledTimes(1);
      expect(result).toBe(user);
      expect(result?.passwordHash).toBe('test-password-hash');
    });

    it('kullanıcı bulunamazsa null döndürmeli', async () => {
      queryBuilder.getOne.mockResolvedValue(null);

      const result = await service.findByEmail('missing@example.com');

      expect(queryBuilder.where).toHaveBeenCalledWith(
        'user.email = :email',
        { email: 'missing@example.com' },
      );

      expect(queryBuilder.getOne).toHaveBeenCalledTimes(1);
      expect(result).toBeNull();
    });
  });
});
