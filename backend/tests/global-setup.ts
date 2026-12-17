import { execSync } from 'node:child_process';
import { config } from 'dotenv';

/** Applies migrations to the test database once before the suite. */
export default function setup() {
  const env = config({ path: '.env.test', override: false }).parsed ?? {};
  if (!env.DATABASE_URL) throw new Error('Create backend/.env.test with a DATABASE_URL for a dedicated test database');
  if (!/test/i.test(env.DATABASE_URL)) throw new Error('Refusing to run: the test DATABASE_URL must point to a database whose name contains "test"');
  execSync('npx prisma migrate deploy', { stdio: 'inherit', env: { ...process.env, DATABASE_URL: env.DATABASE_URL } });
}
