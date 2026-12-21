import * as argon2 from 'argon2';
import { DataSource } from 'typeorm';
import { User, UserRole } from '../users/entities/user.entity';
import { UsersService } from '../users/users.service';
import { seedDemoAccounts } from './seed-demo';

describe('seedDemoAccounts (Phase 2.6)', () => {
  const validEnv: NodeJS.ProcessEnv = {
    NODE_ENV: 'development',
    ALLOW_DEMO_SEED: 'true',
    DEMO_ADMIN_PASSWORD: 'AdminDemoPassword123!',
    DEMO_MANAGER_PASSWORD: 'ManagerDemoPassword123!',
  };

  function makeMockDataSource(initialUsers: Partial<User>[] = []) {
    const store = new Map<string, User>();
    for (const u of initialUsers) {
      store.set(u.email!, u as User);
    }

    const repo = {
      findOne: jest.fn(async ({ where }: { where: { email: string } }) => {
        return store.get(where.email) ?? null;
      }),
      create: jest.fn((data: Partial<User>) => data as User),
      save: jest.fn(async (user: User) => {
        store.set(user.email, user);
        return user;
      }),
    };

    const dataSource = {
      isInitialized: true,
      getRepository: jest.fn(() => repo),
      destroy: jest.fn(),
    } as unknown as DataSource;

    return { dataSource, repo, store };
  }

  it('admin.demo@example.com ve manager.demo@example.com hesaplarını Argon2 hash ile oluşturmalı', async () => {
    const { dataSource, repo, store } = makeMockDataSource();
    const logger = { log: jest.fn(), error: jest.fn() };

    const results = await seedDemoAccounts({
      dataSource,
      env: validEnv,
      logger,
    });

    expect(results).toEqual([
      {
        email: 'admin.demo@example.com',
        role: UserRole.ADMIN,
        action: 'created',
      },
      {
        email: 'manager.demo@example.com',
        role: UserRole.MANAGER,
        action: 'created',
      },
    ]);

    expect(repo.save).toHaveBeenCalledTimes(2);

    const admin = store.get('admin.demo@example.com')!;
    const manager = store.get('manager.demo@example.com')!;

    expect(admin.role).toBe(UserRole.ADMIN);
    expect(admin.passwordHash).toMatch(/^\$argon2/);
    expect(
      await argon2.verify(admin.passwordHash, validEnv.DEMO_ADMIN_PASSWORD!),
    ).toBe(true);

    expect(manager.role).toBe(UserRole.MANAGER);
    expect(manager.passwordHash).toMatch(/^\$argon2/);
    expect(
      await argon2.verify(manager.passwordHash, validEnv.DEMO_MANAGER_PASSWORD!),
    ).toBe(true);

    const allLogs = JSON.stringify(logger.log.mock.calls);
    expect(allLogs).not.toContain(validEnv.DEMO_ADMIN_PASSWORD);
    expect(allLogs).not.toContain(validEnv.DEMO_MANAGER_PASSWORD);
    expect(allLogs).not.toContain('$argon2');
  });

  it('tekrar çalıştırıldığında mevcut eşleşen hesapları şifre değiştirmeden atlamalı', async () => {
    const { dataSource, repo } = makeMockDataSource([
      {
        email: 'admin.demo@example.com',
        role: UserRole.ADMIN,
        passwordHash: 'existing-hash-1',
      },
      {
        email: 'manager.demo@example.com',
        role: UserRole.MANAGER,
        passwordHash: 'existing-hash-2',
      },
    ]);

    const results = await seedDemoAccounts({
      dataSource,
      env: validEnv,
      logger: { log: jest.fn(), error: jest.fn() },
    });

    expect(results).toEqual([
      {
        email: 'admin.demo@example.com',
        role: UserRole.ADMIN,
        action: 'skipped',
      },
      {
        email: 'manager.demo@example.com',
        role: UserRole.MANAGER,
        action: 'skipped',
      },
    ]);
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('mevcut hesabın rolü çakışırsa sessizce yükseltmemeli ve hata fırlatmalı', async () => {
    const { dataSource, repo } = makeMockDataSource([
      {
        email: 'admin.demo@example.com',
        role: UserRole.DEVELOPER,
        passwordHash: 'dev-hash',
      },
    ]);

    await expect(
      seedDemoAccounts({
        dataSource,
        env: validEnv,
        logger: { log: jest.fn(), error: jest.fn() },
      }),
    ).rejects.toThrow('Role conflict for admin.demo@example.com');

    expect(repo.save).not.toHaveBeenCalled();
  });

  it('eksik veya geçersiz parola durumunda hata fırlatmalı', async () => {
    const { dataSource } = makeMockDataSource();

    await expect(
      seedDemoAccounts({
        dataSource,
        env: { ...validEnv, DEMO_ADMIN_PASSWORD: '' },
      }),
    ).rejects.toThrow('DEMO_ADMIN_PASSWORD');

    await expect(
      seedDemoAccounts({
        dataSource,
        env: { ...validEnv, DEMO_MANAGER_PASSWORD: 'short' },
      }),
    ).rejects.toThrow('DEMO_MANAGER_PASSWORD');
  });

  it('production ortamında ALLOW_DEMO_SEED=true olsa bile reddetmeli', async () => {
    const { dataSource } = makeMockDataSource();

    await expect(
      seedDemoAccounts({
        dataSource,
        env: { ...validEnv, NODE_ENV: 'production' },
      }),
    ).rejects.toThrow('Demo seed cannot run in production environment');
  });

  it('ALLOW_DEMO_SEED=true olmadan çalıştırmayı reddetmeli', async () => {
    const { dataSource } = makeMockDataSource();

    await expect(
      seedDemoAccounts({
        dataSource,
        env: { ...validEnv, ALLOW_DEMO_SEED: 'false' },
      }),
    ).rejects.toThrow('ALLOW_DEMO_SEED=true is required');
  });

  it('public kayıt (UsersService.create) yalnızca developer rolü üretmeye devam etmeli', async () => {
    const repo = {
      findOne: jest.fn().mockResolvedValue(null),
      create: jest.fn((data) => data),
      save: jest.fn(async (u) => ({
        id: 'u-dev',
        ...u,
        role: UserRole.DEVELOPER,
        createdAt: new Date(),
      })),
    };
    const usersService = new UsersService(repo as never);

    const created = await usersService.create({
      name: 'Public Dev',
      email: 'public.dev@example.com',
      password: 'StrongPassword123!',
    });

    expect(created.role).toBe(UserRole.DEVELOPER);
    expect(repo.create).toHaveBeenCalledWith(
      expect.not.objectContaining({ role: UserRole.ADMIN }),
    );
  });
});
