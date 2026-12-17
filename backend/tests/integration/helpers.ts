import bcrypt from 'bcrypt';
import request from 'supertest';
import type { Express } from 'express';
import { prisma } from '../../src/config/prisma';
import { createApp } from '../../src/app';
import { DEFAULT_ROLES } from '../../src/config/permissions';
import { resetCustomerIdCache } from '../../src/services/customer-id.service';
import { clearSettingsCache } from '../../src/services/settings.service';

export const ORIGIN = 'http://localhost:3000';
export const ADMIN = { email: 'admin@test.local', username: 'admin', password: 'Admin12345!' };
export const EXEC = { email: 'exec@test.local', username: 'exec', password: 'Exec12345!' };

let app: Express | null = null;
export function getApp(): Express {
  app ??= createApp();
  return app;
}

/** Deletes all data from the test database. */
export async function resetDatabase() {
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  if (tables.length) {
    await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  }
  // Customer ID sequences are not owned by a table, so TRUNCATE does not reset them.
  const sequences = await prisma.$queryRaw<{ name: string }[]>`
    SELECT sequencename AS name FROM pg_sequences WHERE schemaname = 'public' AND sequencename LIKE 'customer_id_seq_%'`;
  for (const s of sequences) await prisma.$executeRawUnsafe(`DROP SEQUENCE IF EXISTS "${s.name}"`);
  resetCustomerIdCache();
  clearSettingsCache();
}

export async function seedBase() {
  await resetDatabase();
  for (const role of DEFAULT_ROLES) await prisma.role.create({ data: role });
  const superAdmin = await prisma.role.findUniqueOrThrow({ where: { name: 'Super Admin' } });
  const exec = await prisma.role.findUniqueOrThrow({ where: { name: 'Customer Care Executive' } });
  await prisma.user.create({
    data: { name: 'Admin', email: ADMIN.email, username: ADMIN.username, roleId: superAdmin.id, passwordHash: await bcrypt.hash(ADMIN.password, 10) },
  });
  await prisma.user.create({
    data: { name: 'Executive', email: EXEC.email, username: EXEC.username, roleId: exec.id, passwordHash: await bcrypt.hash(EXEC.password, 10) },
  });
}

/** A supertest agent that keeps cookies and sends the allowed Origin header. */
export async function loginAs(user: { username: string; password: string }) {
  const agent = request.agent(getApp());
  const res = await agent.post('/api/v1/auth/login').set('Origin', ORIGIN).send({ login: user.username, password: user.password });
  if (res.status !== 200) throw new Error(`Login failed: ${res.status} ${JSON.stringify(res.body)}`);
  return {
    agent,
    get: (url: string) => agent.get(`/api/v1${url}`),
    post: (url: string, body?: unknown) => agent.post(`/api/v1${url}`).set('Origin', ORIGIN).send(body as object),
    patch: (url: string, body?: unknown) => agent.patch(`/api/v1${url}`).set('Origin', ORIGIN).send(body as object),
    del: (url: string) => agent.delete(`/api/v1${url}`).set('Origin', ORIGIN),
    upload: (url: string, fileName: string, content: string | Buffer) =>
      agent.post(`/api/v1${url}`).set('Origin', ORIGIN).attach('file', Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8'), fileName),
  };
}
export type Client = Awaited<ReturnType<typeof loginAs>>;

export async function waitForImport(client: Client, batchId: string) {
  for (let i = 0; i < 100; i++) {
    const res = await client.get(`/imports/${batchId}`);
    if (res.body.data.status !== 'PROCESSING') return res.body.data;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('Import did not finish');
}

/** Upload → preview → commit → wait. Returns preview and final batch. */
export async function runImport(client: Client, module: string, fileName: string, content: string, mode: 'SKIP' | 'UPDATE' = 'SKIP') {
  const up = await client.upload(`/imports/${module}/upload`, fileName, content);
  if (up.status !== 201) throw new Error(`Upload failed: ${JSON.stringify(up.body)}`);
  const { batchId, mapping } = up.body.data;
  const preview = await client.post(`/imports/${batchId}/preview`, { mapping, mode });
  if (preview.status !== 200) throw new Error(`Preview failed: ${JSON.stringify(preview.body)}`);
  const commit = await client.post(`/imports/${batchId}/commit`, { mode });
  if (commit.status !== 202) throw new Error(`Commit failed: ${JSON.stringify(commit.body)}`);
  const batch = await waitForImport(client, batchId);
  const rows = await client.get(`/imports/${batchId}/rows?pageSize=500`);
  return { preview: preview.body.data, batch, rows: rows.body.data as { rowNumber: number; status: string; message: string }[] };
}
