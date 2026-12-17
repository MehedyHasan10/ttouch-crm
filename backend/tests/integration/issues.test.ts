import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../../src/config/prisma';
import { ADMIN, loginAs, seedBase, type Client } from './helpers';

let admin: Client;

beforeAll(async () => {
  await seedBase();
  admin = await loginAs(ADMIN);
});
afterAll(() => prisma.$disconnect());

describe('Issues', () => {
  it('links an issue to an invoice, then unlinks it with a blank invoice', async () => {
    const record = await admin.post('/main-records', { date: '2026-12-01', invoice: 'ISS-1', name: 'Issue Customer', phone: '01733334444', quantity: 1, price: 500 });
    expect(record.status).toBe(201);
    const created = await admin.post('/issues', { invoice: 'ISS-1', date: '2026-12-02', issue: 'Wrong size', priority: 'HIGH' });
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({ invoice: 'ISS-1', customerId: record.body.data.customerId, status: 'OPEN' });

    const unlinked = await admin.patch(`/issues/${created.body.data.id}`, { invoice: '' });
    expect(unlinked.status).toBe(200);
    expect(unlinked.body.data.invoice).toBe('');
    expect(unlinked.body.data.customerId).toBe(record.body.data.customerId);

    const resolved = await admin.patch(`/issues/${created.body.data.id}`, { status: 'RESOLVED', resolution: 'Exchanged' });
    expect(resolved.body.data.status).toBe('RESOLVED');
    expect(resolved.body.data.resolvedAt).not.toBeNull();
  });

  it('rejects an invoice that belongs to a different customer', async () => {
    const other = await admin.post('/customers', { name: 'Other Customer', phone: '01744445555' });
    const res = await admin.post('/issues', { invoice: 'ISS-1', customerRef: other.body.data.id, date: '2026-12-03', issue: 'Mismatch' });
    expect(res.status).toBe(409);
  });
});
