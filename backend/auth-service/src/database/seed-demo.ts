import 'dotenv/config';
import * as argon2 from 'argon2';
import { DataSource } from 'typeorm';
import { User, UserRole } from '../users/entities/user.entity';
import defaultDataSource from './data-source';

export interface DemoAccountSpec {
  name: string;
  email: string;
  role: UserRole;
  passwordEnvKey: 'DEMO_ADMIN_PASSWORD' | 'DEMO_MANAGER_PASSWORD';
}

export const DEMO_ACCOUNTS: readonly DemoAccountSpec[] = [
  {
    name: 'Admin Demo',
    email: 'admin.demo@example.com',
    role: UserRole.ADMIN,
    passwordEnvKey: 'DEMO_ADMIN_PASSWORD',
  },
  {
    name: 'Manager Demo',
    email: 'manager.demo@example.com',
    role: UserRole.MANAGER,
    passwordEnvKey: 'DEMO_MANAGER_PASSWORD',
  },
];

export interface SeedDemoResult {
  email: string;
  role: UserRole;
  action: 'created' | 'skipped';
}

function validatePassword(password: string | undefined, envKey: string): string {
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
    throw new Error(
      `${envKey} must be a string between 8 and 128 characters`,
    );
  }
  return password;
}

export async function seedDemoAccounts(options?: {
  dataSource?: DataSource;
  env?: NodeJS.ProcessEnv;
  logger?: Pick<Console, 'log' | 'error'>;
}): Promise<SeedDemoResult[]> {
  const env = options?.env ?? process.env;
  const logger = options?.logger ?? console;

  if (env.NODE_ENV === 'production') {
    throw new Error('Demo seed cannot run in production environment');
  }

  if (env.ALLOW_DEMO_SEED !== 'true') {
    throw new Error('ALLOW_DEMO_SEED=true is required to run demo seed');
  }

  const passwords = new Map<string, string>();
  for (const account of DEMO_ACCOUNTS) {
    passwords.set(
      account.email,
      validatePassword(env[account.passwordEnvKey], account.passwordEnvKey),
    );
  }

  const ds = options?.dataSource ?? defaultDataSource;
  const shouldManageConnection = !options?.dataSource;

  if (shouldManageConnection && !ds.isInitialized) {
    await ds.initialize();
  }

  const results: SeedDemoResult[] = [];

  try {
    const userRepo = ds.getRepository(User);

    for (const account of DEMO_ACCOUNTS) {
      const normalizedEmail = account.email.trim().toLowerCase();
      const existing = await userRepo.findOne({
        where: { email: normalizedEmail },
      });

      if (existing) {
        if (existing.role !== account.role) {
          throw new Error(
            `Role conflict for ${normalizedEmail}: expected ${account.role}, found ${existing.role}`,
          );
        }

        logger.log(`[seed:demo] Skipped existing ${account.role}: ${normalizedEmail}`);
        results.push({
          email: normalizedEmail,
          role: account.role,
          action: 'skipped',
        });
        continue;
      }

      const rawPassword = passwords.get(account.email)!;
      const passwordHash = await argon2.hash(rawPassword);

      const user = userRepo.create({
        name: account.name,
        email: normalizedEmail,
        passwordHash,
        role: account.role,
        isActive: true,
      });

      await userRepo.save(user);
      logger.log(`[seed:demo] Created ${account.role}: ${normalizedEmail}`);
      results.push({
        email: normalizedEmail,
        role: account.role,
        action: 'created',
      });
    }

    return results;
  } finally {
    if (shouldManageConnection && ds.isInitialized) {
      await ds.destroy();
    }
  }
}

if (require.main === module) {
  seedDemoAccounts()
    .then(() => {
      process.exit(0);
    })
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[seed:demo] Failed: ${message}`);
      process.exit(1);
    });
}
