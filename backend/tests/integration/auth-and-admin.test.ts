import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../../src/config/prisma';
import { ADMIN, EXEC, ORIGIN, getApp, loginAs, seedBase, type Client } from './helpers';

let admin: Client;
let exec: Client;

beforeAll(async () => {
  await seedBase();
  admin = await loginAs(ADMIN);
  exec = await loginAs(EXEC);
});
afterAll(() => prisma.$disconnect());

const refreshCookie = (res: request.Response) =>
  ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith('crm_rt='))!.split(';')[0];

describe('Authentication', () => {
  it('rejects wrong credentials and unauthenticated requests', async () => {
    const res = await request(getApp()).post('/api/v1/auth/login').set('Origin', ORIGIN).send({ login: 'admin', password: 'wrong' });
    expect(res.status).toBe(401);
    expect((await request(getApp()).get('/api/v1/customers')).status).toBe(401);
  });

  it('locks an account after repeated failures', async () => {
    const app = getApp();
    for (let i = 0; i < 5; i++) await request(app).post('/api/v1/auth/login').send({ login: 'exec@test.local', password: 'nope' });
    const locked = await request(app).post('/api/v1/auth/login').send({ login: 'exec@test.local', password: EXEC.password });
    expect(locked.status).toBe(423);
    await prisma.user.update({ where: { email: EXEC.email }, data: { lockedUntil: null, failedLoginAttempts: 0 } });
  });

  it('rotates refresh tokens and revokes the session when an old token is replayed', async () => {
    const app = getApp();
    const login = await request(app).post('/api/v1/auth/login').send({ login: 'admin', password: ADMIN.password, remember: true });
    const first = refreshCookie(login);
    const refreshed = await request(app).post('/api/v1/auth/refresh').set('Cookie', first);
    expect(refreshed.status).toBe(200);
    const second = refreshCookie(refreshed);
    expect(second).not.toBe(first);

    // Simulate the grace window having passed, then replay the old token.
    await prisma.session.updateMany({ where: { rotatedAt: { not: null } }, data: { rotatedAt: new Date(Date.now() - 60000) } });
    expect((await request(app).post('/api/v1/auth/refresh').set('Cookie', first)).status).toBe(401);
    expect((await request(app).post('/api/v1/auth/refresh').set('Cookie', second)).status).toBe(401);
  });

  it('blocks state-changing requests from foreign origins', async () => {
    const res = await admin.agent.post('/api/v1/customers').set('Origin', 'https://evil.example').send({ name: 'X', phone: '01700000009' });
    expect(res.status).toBe(403);
  });
});

describe('Permissions', () => {
  it('lets an executive create records but not delete, import, export or manage users', async () => {
    const created = await exec.post('/main-records', { date: '2026-12-01', invoice: 'E-1', name: 'Exec Customer', phone: '01712000000', quantity: 1, price: 500 });
    expect(created.status).toBe(201);
    expect((await exec.del(`/main-records/${created.body.data.id}`)).status).toBe(403);
    expect((await exec.post('/main-records/export', { format: 'csv' })).status).toBe(403);
    expect((await exec.upload('/imports/main/upload', 'a.csv', 'Invoice\nX')).status).toBe(403);
    expect((await exec.get('/users')).status).toBe(403);
    expect((await exec.get('/audit-logs')).status).toBe(403);
  });

  it('prevents privilege escalation when assigning roles', async () => {
    const roles = await admin.get('/roles');
    const viewer = roles.body.data.find((r: { name: string }) => r.name === 'Viewer');
    const created = await admin.post('/users', { name: 'Viewer User', email: 'viewer@test.local', roleId: viewer.id, password: 'Viewer12345' });
    expect(created.status).toBe(201);
    const superAdmin = roles.body.data.find((r: { name: string }) => r.name === 'Super Admin');
    expect((await admin.patch(`/roles/${superAdmin.id}`, { name: 'Hacked', permissions: [] })).status).toBe(400);
    const me = await prisma.user.findUniqueOrThrow({ where: { email: ADMIN.email } });
    expect((await admin.patch(`/users/${me.id}`, { isActive: false })).status).toBe(400);
  });
});

describe('Settings and Customer ID sequence', () => {
  it('uses the configured prefix and skips IDs already taken', async () => {
    expect((await admin.patch('/settings', { customerIdPrefix: 'CRM', customerIdStart: 500 })).status).toBe(200);
    await admin.post('/customers', { customerId: 'CRM500', name: 'Legacy', phone: '01733333333' });
    const next = await admin.post('/customers', { name: 'Fresh', phone: '01744444444' });
    expect(next.status).toBe(201);
    expect(next.body.data.customerId).toBe('CRM501');
  });
});

describe('Customer merge', () => {
  it('moves history to the survivor and keeps the retired Customer ID as an alias', async () => {
    const a = await admin.post('/main-records', { date: '2026-12-01', invoice: 'M-1', name: 'Nusrat Jahan', phone: '01755555555', address: 'Banani Road 11', quantity: 1, price: 100 });
    const b = await admin.post('/main-records', { date: '2026-12-02', invoice: 'M-2', name: 'Nusrat Jahan', phone: '01766666666', address: 'Banani Road 11', quantity: 1, price: 200, issue: 'Late' });
    const survivorId = a.body.data.customerRef;
    const mergedRef = b.body.data.customerRef;
    const mergedCustomerId = b.body.data.customerId;

    const dupes = await admin.get('/customers/duplicates');
    expect(dupes.body.data.some((g: { customers: { id: string }[] }) => g.customers.some((c) => c.id === mergedRef))).toBe(true);

    const preview = await admin.post('/customers/merge/preview', { survivorId, mergeIds: [mergedRef] });
    expect(preview.body.data.moving).toMatchObject({ sales: 1, issues: 1, phones: ['01766666666'] });

    const merged = await admin.post('/customers/merge', { survivorId, mergeIds: [mergedRef], reason: 'Same person, two numbers' });
    expect(merged.status).toBe(200);
    const profile = await admin.get(`/customers/${survivorId}`);
    expect(profile.body.data.stats.totalOrders).toBe(2);
    expect(profile.body.data.aliases).toContain(mergedCustomerId);
    expect(profile.body.data.phones.map((p: { phone: string }) => p.phone)).toContain('01766666666');

    // The old ID and the merged phone now resolve to the survivor.
    const lookup = await admin.get(`/customers/lookup?customerId=${mergedCustomerId}`);
    expect(lookup.body.data.id).toBe(survivorId);
    const again = await admin.post('/main-records', { date: '2026-12-03', invoice: 'M-3', name: 'Nusrat', phone: '01766666666', quantity: 1, price: 50 });
    expect(again.body.data.customerRef).toBe(survivorId);
  });
});
