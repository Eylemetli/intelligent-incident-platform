import 'dotenv/config';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { Client } from 'pg';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { User, UserRole } from '../src/users/entities/user.entity';
import { CreateUsersTable1793698075811 } from '../src/database/migrations/1793698075811-CreateUsersTable';
import * as argon2 from 'argon2';
import { UsersService } from '../src/users/users.service';

describe('Auth Service PostgreSQL Integration (Isolated DB)', () => {
  const testDbName = `iip_test_auth_${Date.now()}`;
  const originalDbName = process.env.DB_DATABASE;
  const originalJwtSecret = process.env.JWT_SECRET;
  const originalJwtExpires = process.env.JWT_EXPIRES_IN_SECONDS;

  let app: INestApplication;
  let adminClient: Client;
  let testDataSource: DataSource;

  beforeAll(async () => {
    const host = process.env.DB_HOST ?? '127.0.0.1';
    const port = Number(process.env.DB_PORT ?? 5432);
    const user = process.env.DB_USERNAME ?? 'incident_user';
    const password = process.env.DB_PASSWORD;

    adminClient = new Client({
      host,
      port,
      user,
      password,
      database: 'postgres',
    });
    await adminClient.connect();
    await adminClient.query(`CREATE DATABASE "${testDbName}"`);

    const extClient = new Client({
      host,
      port,
      user,
      password,
      database: testDbName,
    });
    await extClient.connect();
    await extClient.query('CREATE EXTENSION IF NOT EXISTS "uuid-ossp"');
    await extClient.end();

    testDataSource = new DataSource({
      type: 'postgres',
      host,
      port,
      username: user,
      password,
      database: testDbName,
      entities: [User],
      migrations: [CreateUsersTable1793698075811],
      synchronize: false,
    });
    await testDataSource.initialize();
    await testDataSource.runMigrations();
    await testDataSource.destroy();

    // Uygulamanın geçici test veritabanını kullanmasını sağla
    process.env.DB_DATABASE = testDbName;
    process.env.JWT_SECRET = 'pg-integration-jwt-secret-test-only';
    process.env.JWT_EXPIRES_IN_SECONDS = '900';

    // Environment doğrulamasından önce test değerleri hazırlanmış olmalı
    const { AppModule } = await import('../src/app.module.js');

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    // Uygulamanın doğru veritabanına bağlandığını doğrula
    const appDataSource = moduleFixture.get(DataSource);
    expect(appDataSource.options.database).toBe(testDbName);

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
  }, 30_000);

  afterAll(async () => {
    if (app) {
      await app.close();
    }
    // Test öncesindeki environment değerlerini geri yükle
    if (originalDbName !== undefined) {
      process.env.DB_DATABASE = originalDbName;
    } else {
      delete process.env.DB_DATABASE;
    }

    if (originalJwtSecret !== undefined) {
      process.env.JWT_SECRET = originalJwtSecret;
    } else {
      delete process.env.JWT_SECRET;
    }

    if (originalJwtExpires !== undefined) {
      process.env.JWT_EXPIRES_IN_SECONDS = originalJwtExpires;
    } else {
      delete process.env.JWT_EXPIRES_IN_SECONDS;
    }
    if (adminClient) {
      await adminClient.query(
        `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
        [testDbName],
      );
      await adminClient.query(`DROP DATABASE IF EXISTS "${testDbName}"`);
      await adminClient.end();
    }
  }, 30_000);

  it('gerçek PostgreSQL üzerinde kayıt, unique constraint, login, JWT/RolesGuard ve health check doğrulamalı', async () => {
    const registerPayload = {
      name: 'PG Auth User',
      email: 'Pg.User@Example.COM',
      password: 'StrongPassword123!',
    };

    const [r1, r2] = await Promise.all([
      request(app.getHttpServer()).post('/users/register').send(registerPayload),
      request(app.getHttpServer()).post('/users/register').send(registerPayload),
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([201, 409]);

    const loginRes = await request(app.getHttpServer())
      .post('/auth/login')
      .send({
        email: 'pg.user@example.com',
        password: 'StrongPassword123!',
      })
      .expect(200);

    const token = loginRes.body.accessToken as string;
    expect(token).toEqual(expect.any(String));

    const profileRes = await request(app.getHttpServer())
      .get('/auth/profile')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(profileRes.body.user.role).toBe(UserRole.DEVELOPER);

    await request(app.getHttpServer())
      .get('/auth/developer-only')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    await request(app.getHttpServer())
      .get('/auth/admin-only')
      .set('Authorization', `Bearer ${token}`)
      .expect(403);

    const readyRes = await request(app.getHttpServer())
      .get('/health/ready')
      .expect(200);
    expect(readyRes.body.status).toBe('ok');
  });

  it('gerçek PostgreSQL üzerinde şifre hashleme ve hassas veri güvenliğini doğrulamalı', async () => {
    const registerPayload = {
      name: 'Password Security User',
      email: 'security@example.com',
      password: 'SecurePassword123!',
    };

    // Yeni kullanıcı oluştur.
    const registerRes = await request(app.getHttpServer())
      .post('/users/register')
      .send(registerPayload)
      .expect(201);

    expect(registerRes.body.role).toBe(UserRole.DEVELOPER);
    expect(registerRes.body).not.toHaveProperty('password');
    expect(registerRes.body).not.toHaveProperty('passwordHash');

    const dataSource = app.get(DataSource);

    // Sorguların geçici test veritabanında çalıştığını doğrula.
    expect(dataSource.options.database).toBe(testDbName);

    const repository = dataSource.getRepository(User);

    // Normal TypeORM sorgusunda şifre hashi gelmemeli.
    const normalUser = await repository.findOneByOrFail({
      email: registerPayload.email,
    });

    expect(normalUser.passwordHash).toBeUndefined();

    // Login sorgusunda şifre hashi özellikle getirilmeli.
    const usersService = app.get(UsersService);

    const loginUser = await usersService.findByEmail(
      registerPayload.email,
    );

    expect(loginUser).not.toBeNull();
    expect(loginUser?.passwordHash).toMatch(/^\$argon2id\$/);

    // Veritabanında saklanan gerçek hash değerini kontrol et.
    const rows = await dataSource.query(
      'SELECT password_hash FROM users WHERE email = $1',
      [registerPayload.email],
    );

    expect(rows).toHaveLength(1);

    const storedHash = rows[0].password_hash as string;

    expect(storedHash).not.toBe(registerPayload.password);
    expect(storedHash).toBe(loginUser?.passwordHash);

    expect(
      await argon2.verify(storedHash, registerPayload.password),
    ).toBe(true);

    // Doğru şifreyle giriş yapılabilmeli.
    const loginRes = await request(app.getHttpServer())
      .post('/auth/login')
      .send({
        email: registerPayload.email,
        password: registerPayload.password,
      })
      .expect(200);

    expect(loginRes.body.accessToken).toEqual(expect.any(String));
    expect(loginRes.body).not.toHaveProperty('passwordHash');
    expect(loginRes.body).not.toHaveProperty('password');

    // Yanlış şifreyle giriş engellenmeli.
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({
        email: registerPayload.email,
        password: 'WrongPassword123!',
      })
      .expect(401);

    // Maksimum şifre uzunluğu HTTP seviyesinde uygulanmalı.
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({
        email: registerPayload.email,
        password: 'a'.repeat(129),
      })
      .expect(400);

    // Kayıt sırasında admin rolü atanamamalı.
    await request(app.getHttpServer())
      .post('/users/register')
      .send({
        name: 'Unauthorized Admin',
        email: 'unauthorized@example.com',
        password: 'SecurePassword123!',
        role: UserRole.ADMIN,
      })
      .expect(400);

    // Yetkisiz kayıt veritabanına yazılmamalı.
    const unauthorizedUser = await repository.findOneBy({
      email: 'unauthorized@example.com',
    });

    expect(unauthorizedUser).toBeNull();
  }, 30_000);
});
