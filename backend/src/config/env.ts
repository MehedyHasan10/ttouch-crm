import 'dotenv/config';
import { z } from 'zod';

const bool = z
  .string()
  .optional()
  .transform((v) => v === 'true' || v === '1');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  /** Database connections per API process (used unless DATABASE_URL sets connection_limit). */
  DATABASE_POOL_SIZE: z.coerce.number().int().min(5).max(100).default(20),
  JWT_SECRET: z
    .string()
    .min(32, 'JWT_SECRET must be at least 32 characters')
    .refine((v) => !v.startsWith('REPLACE_'), 'Set JWT_SECRET to a random secret'),
  ACCESS_TOKEN_TTL_MINUTES: z.coerce.number().int().min(1).max(1440).default(15),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  CORS_ORIGINS: z.string().default('http://localhost:3000'),
  COOKIE_SECURE: bool,
  TRUST_PROXY: z.coerce.number().int().min(0).max(10).default(1),
  BCRYPT_ROUNDS: z.coerce.number().int().min(10).max(15).default(12),
  IMPORT_MAX_FILE_MB: z.coerce.number().min(1).max(100).default(25),
  IMPORT_MAX_ROWS: z.coerce.number().int().min(1).max(100000).default(30000),
  /** Parallel workers per import. Keep well below the database connection pool size. */
  IMPORT_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(6),
  EXPORT_MAX_ROWS: z.coerce.number().int().min(100).max(1000000).default(100000),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  const details = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
  // Fail fast with a readable message instead of a stack trace deep inside the app.
  console.error(`Invalid backend environment configuration:\n${details}`);
  process.exit(1);
}

export const env = {
  ...parsed.data,
  corsOrigins: parsed.data.CORS_ORIGINS.split(',')
    .map((o) => o.trim().replace(/\/$/, ''))
    .filter(Boolean),
  isProduction: parsed.data.NODE_ENV === 'production',
  isTest: parsed.data.NODE_ENV === 'test',
};
