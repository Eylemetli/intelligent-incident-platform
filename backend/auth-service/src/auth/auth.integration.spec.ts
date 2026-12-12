import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { TypeOrmHealthIndicator } from '@nestjs/terminus';
import { getRepositoryToken } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { User, UserRole } from '../users/entities/user.entity';

describe('Auth Service HTTP Integration', () => {
  let app: INestApplication;
  const usersStore = new Map<string, User>();

  const mockQueryBuilder = {
    addSelect: jest.fn().mockReturnThis(),

    where: jest.fn().mockReturnThis(),

    getOne: jest.fn(async () => {
      const lastCall = mockQueryBuilder.where.mock.calls.at(-1);
      const email = lastCall?.[1]?.email;

      // Login sorgusunda e-postaya göre kullanıcıyı getir.
      for (const user of usersStore.values()) {
        if (user.email === email) {
          return user;
        }
      }

      return null;
    }),
  };

  const mockUserRepository = {
    createQueryBuilder: jest.fn().mockReturnValue(mockQueryBuilder),
    findOne: jest.fn(async ({ where }: { where: { email: string } }) => {
      for (const user of usersStore.values()) {
        if (user.email === where.email) {
          return user;
        }
      }
      return null;
    }),
    create: jest.fn((data: Partial<User>) => ({
      id: randomUUID(),
      role: UserRole.DEVELOPER,
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
      ...data,
    })),
    save: jest.fn(async (user: User) => {
      for (const existing of usersStore.values()) {
        if (existing.email === user.email && existing.id !== user.id) {
          throw { code: '23505' };
        }
      }
      usersStore.set(user.id, user);
      return user;
    }),
  };

  const mockDataSource = {
    isInitialized: true,
    destroy: jest.fn(),
  };

  const mockDbHealthIndicator = {
    pingCheck: jest.fn().mockResolvedValue({ database: { status: 'up' } }),
  };

  const originalEnv = { ...process.env };

  beforeAll(async () => {
    // Test ortamını yerel .env dosyasından bağımsız hale getir.
    Object.assign(process.env, {
      PORT: '3001',
      DB_HOST: 'localhost',
      DB_PORT: '5432',
      DB_USERNAME: 'test',
      DB_PASSWORD: 'test',
      DB_DATABASE: 'test_auth_db',
      JWT_SECRET: 'integration-test-jwt-secret-key-auth',
      JWT_EXPIRES_IN_SECONDS: '900',
    });

    // Environment hazırlandıktan sonra AppModule yüklenir.
    const { AppModule } = await import('../app.module.js');
    const mockConfigService = {
      getOrThrow: jest.fn((key: string) => {
        const values: Record<string, string> = {
          DB_HOST: 'localhost',
          DB_PORT: '5432',
          DB_USERNAME: 'test',
          DB_PASSWORD: 'test',
          DB_DATABASE: 'test_auth_db',
          JWT_SECRET: 'integration-test-jwt-secret-key-auth',
          JWT_EXPIRES_IN_SECONDS: '900',
        };
        if (!(key in values)) {
          throw new Error(`Missing config key: ${key}`);
        }
        return values[key];
      }),
    };

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(ConfigService)
      .useValue(mockConfigService)
      .overrideProvider(DataSource)
      .useValue(mockDataSource)
      .overrideProvider(getRepositoryToken(User))
      .useValue(mockUserRepository)
      .overrideProvider(TypeOrmHealthIndicator)
      .useValue(mockDbHealthIndicator)
      .compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
  });

  beforeEach(() => {
    usersStore.clear();
    jest.clearAllMocks();
  });

  afterAll(async () => {
    try {
      await app?.close();
    } finally {
      process.env = originalEnv;
    }
  });

  it('kayıt -> login -> profile -> rol guard ve metrics akışını uçtan uca doğrulamalı', async () => {
    const registerRes = await request(app.getHttpServer())
      .post('/users/register')
      .send({
        name: 'Integration User',
        email: 'Integration.User@Example.COM',
        password: 'StrongPassword123!',
      })
      .expect(201);

    expect(registerRes.body).toEqual(
      expect.objectContaining({
        name: 'Integration User',
        email: 'integration.user@example.com',
        role: UserRole.DEVELOPER,
      }),
    );
    expect(registerRes.body).not.toHaveProperty('passwordHash');
    expect(registerRes.body).not.toHaveProperty('password');

    // Mükerrer kayıt engellenmeli.
    await request(app.getHttpServer())
      .post('/users/register')
      .send({
        name: 'Integration User',
        email: 'integration.user@example.com',
        password: 'StrongPassword123!',
      })
      .expect(409);

    // Yanlış şifre ile login reddedilmeli.
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({
        email: 'integration.user@example.com',
        password: 'WrongPassword!',
      })
      .expect(401);

    // Başarılı login ile JWT alınmalı.
    const loginRes = await request(app.getHttpServer())
      .post('/auth/login')
      .send({
        email: 'integration.user@example.com',
        password: 'StrongPassword123!',
      })
      .expect(200);

    expect(loginRes.body).toEqual(
      expect.objectContaining({
        accessToken: expect.any(String),
        tokenType: 'Bearer',
        expiresIn: 900,
      }),
    );

    const token = loginRes.body.accessToken as string;

    // Token olmadan profile reddedilmeli.
    await request(app.getHttpServer()).get('/auth/profile').expect(401);

    // Geçerli token ile profile erişilmeli.
    const profileRes = await request(app.getHttpServer())
      .get('/auth/profile')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(profileRes.body.user).toEqual(
      expect.objectContaining({
        email: 'integration.user@example.com',
        role: UserRole.DEVELOPER,
      }),
    );

    // Developer rolü developer-only endpoint'ine erişebilmeli, admin/manager alanına erişememeli.
    await request(app.getHttpServer())
      .get('/auth/developer-only')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    await request(app.getHttpServer())
      .get('/auth/admin-only')
      .set('Authorization', `Bearer ${token}`)
      .expect(403);

    await request(app.getHttpServer())
      .get('/auth/manager-only')
      .set('Authorization', `Bearer ${token}`)
      .expect(403);

    // Health ve Prometheus metrics endpoint'leri çalışmalı.
    await request(app.getHttpServer()).get('/health/live').expect(200);
    await request(app.getHttpServer()).get('/health/ready').expect(200);

    const metricsRes = await request(app.getHttpServer())
      .get('/metrics')
      .expect(200);
    expect(metricsRes.text).toContain('http_requests_total');
  });

  it('DTO whitelist ihlallerini ValidationPipe ile 400 olarak reddetmeli', async () => {
    await request(app.getHttpServer())
      .post('/users/register')
      .send({
        name: 'Test User',
        email: 'valid@example.com',
        password: 'StrongPassword123!',
        role: UserRole.ADMIN,
      })
      .expect(400);
    // Geçersiz kayıt isteği veritabanına ulaşmamalı.
    expect(mockUserRepository.create).not.toHaveBeenCalled();
    expect(mockUserRepository.save).not.toHaveBeenCalled();
    expect(usersStore.size).toBe(0);
  });

  it.each([
    UserRole.ADMIN,
    UserRole.MANAGER,
  ])('%s kullanıcısının HTTP yetkilerini doğrulamalı', async (role) => {
    const email = `${role}@example.com`;
    const password = 'StrongPassword123!';

    // Normal kayıt işlemiyle kullanıcı oluştur.
    const registerRes = await request(app.getHttpServer())
      .post('/users/register')
      .send({
        name: `${role} Test User`,
        email,
        password,
      })
      .expect(201);

    const userId = registerRes.body.id as string;
    const user = usersStore.get(userId);

    expect(user).toBeDefined();

    // Yalnızca test ortamında yetkili kullanıcı hazırla.
    usersStore.set(userId, {
      ...user!,
      role,
    });

    // Gerçek login işlemiyle JWT al.
    const loginRes = await request(app.getHttpServer())
      .post('/auth/login')
      .send({
        email,
        password,
      })
      .expect(200);

    const token = loginRes.body.accessToken as string;

    // Kullanıcı kendi profiline erişebilmeli.
    const profileRes = await request(app.getHttpServer())
      .get('/auth/profile')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(profileRes.body.user).toEqual(
      expect.objectContaining({
        sub: userId,
        email,
        role,
      }),
    );

    // Kullanıcı yalnızca kendi rolüne ait alana erişebilmeli.
    for (const targetRole of Object.values(UserRole)) {
      const expectedStatus = role === targetRole
        ? 200
        : 403;

      await request(app.getHttpServer())
        .get(`/auth/${targetRole}-only`)
        .set('Authorization', `Bearer ${token}`)
        .expect(expectedStatus);
    }
  });

  it.each([
    'profile',
    'admin-only',
    'manager-only',
    'developer-only',
  ])('tokensız /auth/%s erişimini engellemeli', async (endpoint) => {
    await request(app.getHttpServer())
      .get(`/auth/${endpoint}`)
      .expect(401);
  });

  it.each([
    'profile',
    'admin-only',
    'manager-only',
    'developer-only',
  ])('geçersiz token ile /auth/%s erişimini engellemeli', async (endpoint) => {
    await request(app.getHttpServer())
      .get(`/auth/${endpoint}`)
      .set('Authorization', 'Bearer invalid-token')
      .expect(401);
  });
});
