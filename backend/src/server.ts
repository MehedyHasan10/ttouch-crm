import { env } from './config/env';
import { prisma } from './config/prisma';
import { createApp } from './app';
import { recoverInterruptedImports } from './services/import.service';

async function main() {
  await prisma.$connect();
  await recoverInterruptedImports();

  const app = createApp();
  const server = app.listen(env.PORT, env.HOST, () => {
    console.log(`Centralized CRM API listening on http://${env.HOST}:${env.PORT}/api/v1 (${env.NODE_ENV})`);
  });
  // Large exports and uploads can take a while.
  server.requestTimeout = 5 * 60 * 1000;

  const shutdown = (signal: string) => {
    console.log(`${signal} received, shutting down…`);
    server.close(async () => {
      await prisma.$disconnect();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch(async (e) => {
  console.error('Failed to start the API:', e);
  await prisma.$disconnect().catch(() => undefined);
  process.exit(1);
});
