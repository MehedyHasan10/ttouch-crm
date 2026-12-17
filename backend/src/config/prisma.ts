import { Prisma, PrismaClient } from '@prisma/client';
import { env } from './env';

/** Adds a connection pool size unless the URL already sets one. Imports run several transactions in parallel. */
function withPoolSize(url: string): string {
  if (/[?&]connection_limit=/.test(url)) return url;
  return `${url}${url.includes('?') ? '&' : '?'}connection_limit=${env.DATABASE_POOL_SIZE}`;
}

export const prisma = new PrismaClient({
  datasources: { db: { url: withPoolSize(env.DATABASE_URL) } },
  log: env.isProduction ? ['error'] : ['warn', 'error'],
});

export type Tx = Prisma.TransactionClient;
export type Db = PrismaClient | Tx;
