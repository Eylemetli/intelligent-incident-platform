import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { TypeOrmHealthIndicator } from '@nestjs/terminus';
import { getRepositoryToken } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../app.module';
import { User, UserRole } from '../users/entities/user.entity';

describe('Auth Service HTTP Integration', () => {
  let app: INestApplication;
  const usersStore = new Map<string, User>();

  const mockUserRepository = {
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

  beforeAll(async () => {
    const mockConfigService = {
      getOrThrow: jest.fn((key: string) => {
        const values: Record<string, string> = {
          DB_HOST: 'localhost',
          DB_PORT: '5432',
          DB_USERNAME: 'test',
          DB_PASSWORD: 'test',
          DB_DATABASE: 'test_auth_db',
          JWT_SECRET: 'integration-test-jwt-secret-key',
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
    await app.close();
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
  });
});
