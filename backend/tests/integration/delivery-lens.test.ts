import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { prisma } from '../../src/config/prisma';
import { ADMIN, EXEC, loginAs, seedBase, type Client } from './helpers';

// A fake token for tests only; the provider is mocked, nothing leaves the machine.
const TOKEN = 'ttc_test_0123456789abcdef0123456789abcdef';

const providerData = {
  phone: '01712345678',
  total: 12,
  success: 9,
  cancel: 3,
  successRate: 75,
  risk: 'MEDIUM',
  fraudFound: true,
  fraudCount: 1,
  fraudMessage: '1 fraud report found',
  couriers: [
    {
      courier: 'Steadfast',
      slug: 'steadfast',
      logo: 'https://res.cloudinary.com/demo/steadfast.png',
      total: 8,
      success: 6,
      cancel: 2,
      successRate: 75,
      rating: 'good',
      fraudFound: true,
      fraudCount: 1,
      fraudMessage: '',
      fraudReports: [
        {
          id: 'r1',
          phone: '01712345678',
          name: 'Test Shop',
          details: 'Did not receive the parcel',
          consignmentId: 'C-1',
          image: null,
          userId: 'u1',
          createdAt: '2026-11-01T10:00:00.000Z',
          raw: { category: 'fake_order', category_labels: ['Fake order', 'Not answering calls'], category_label: 'Fake order' },
        },
      ],
    },
    { courier: 'Pathao', slug: 'pathao', logo: 'javascript:alert(1)', total: '4', success: '3', cancel: '1', successRate: '75.0', rating: '', fraudReports: [] },
  ],
};

function mockProvider(status: number, body: unknown) {
  return vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
}

let admin: Client;
let exec: Client;
let customerRef: string;

beforeAll(async () => {
  await seedBase();
  admin = await loginAs(ADMIN);
  exec = await loginAs(EXEC);
  const base = { address: 'Mirpur 10', quantity: 1, district: 'Dhaka' };
  const created = await admin.post('/main-records', { ...base, date: '2026-12-01', invoice: 'DL-1', name: 'Karim', phone: '01712345678', price: 1000, dc: 100, discount: 50 });
  customerRef = created.body.data.customerRef;
  await admin.post('/main-records', { ...base, date: '2026-12-02', invoice: 'DL-2', name: 'Karim', phone: '01712345678', price: 500, agent: 'Cancelled' });
  await admin.post('/main-records', { ...base, date: '2026-12-03', invoice: 'DL-3', name: 'Salma', phone: '01822222222', price: 3000, agent: 'RX' });
  await admin.post('/customers', { name: 'No Orders', phone: '01933333333' });
});
afterEach(() => vi.restoreAllMocks());
afterAll(() => prisma.$disconnect());

describe('Delivery Lens settings', () => {
  it('explains that the connection is missing before a token is saved', async () => {
    const res = await admin.post(`/customers/${customerRef}/risk-check`);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('DELIVERY_LENS_NOT_CONFIGURED');
    expect((await admin.get('/settings')).body.data.deliveryLensConfigured).toBe(false);
  });

  it('stores the token encrypted and only ever returns a masked preview', async () => {
    const res = await admin.patch('/settings/delivery-lens', { token: TOKEN });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ tokenConfigured: true, tokenPreview: 'ttc_test…cdef', url: 'https://deliverylensbd.com/api/search/api' });
    expect(JSON.stringify(res.body)).not.toContain(TOKEN);

    const stored = await prisma.setting.findUniqueOrThrow({ where: { key: 'deliveryLens.token' } });
    expect(String(stored.value)).not.toContain(TOKEN);
    const audits = await prisma.auditLog.findMany({ where: { entity: 'Settings' } });
    expect(JSON.stringify(audits)).not.toContain(TOKEN);
    expect((await admin.get('/settings')).body.data.deliveryLensConfigured).toBe(true);
  });

  it('rejects non-https URLs and blocks users without settings.manage', async () => {
    expect((await admin.patch('/settings/delivery-lens', { url: 'http://example.com/api' })).status).toBe(422);
    expect((await exec.get('/settings/delivery-lens')).status).toBe(403);
    expect((await exec.patch('/settings/delivery-lens', { token: 'x' })).status).toBe(403);
  });

  it('tests the connection with the saved token', async () => {
    const fetchMock = mockProvider(200, { success: true, data: providerData });
    const res = await admin.post('/settings/delivery-lens/test', { phone: '+8801712345678' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ risk: 'MEDIUM', total: 12, successRate: 75 });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://deliverylensbd.com/api/search/api');
    expect((init.headers as Record<string, string>)['x-api-token']).toBe(TOKEN);
    expect(JSON.parse(String(init.body))).toEqual({ phone: '01712345678' });
  });

  it('reports a rejected token without exposing it', async () => {
    mockProvider(401, { success: false, message: 'Invalid token' });
    const res = await admin.post('/settings/delivery-lens/test', { phone: '01712345678' });
    expect(res.status).toBe(502);
    expect(res.body.code).toBe('DELIVERY_LENS_AUTH');
    expect(JSON.stringify(res.body)).not.toContain(TOKEN);
  });
});

describe('Customer risk checks', () => {
  it('runs a check, saves the result and updates the customer', async () => {
    mockProvider(200, { success: true, data: providerData });
    const res = await exec.post(`/customers/${customerRef}/risk-check`);
    expect(res.status).toBe(200);
    expect(res.body.data.customer).toMatchObject({ riskCheck: 'MEDIUM', riskSuccessRate: 75, riskFraudCount: 1 });
    expect(res.body.data.customer.riskCheckedAt).toBeTruthy();
    const { result } = res.body.data.check;
    expect(result.couriers).toHaveLength(2);
    expect(result.couriers[0].fraudReports[0]).toMatchObject({ name: 'Test Shop', categories: ['Fake order', 'Not answering calls'] });
    // Numeric strings are normalized and unsafe logo URLs dropped.
    expect(result.couriers[1]).toMatchObject({ total: 4, successRate: 75, logo: '' });

    const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: 'RISK_CHECK', customerId: customerRef } });
    expect(audit.summary).toMatch(/MEDIUM/);
  });

  it('returns the latest result and history', async () => {
    mockProvider(200, { success: true, data: { ...providerData, risk: 'low', successRate: 90, fraudCount: 0 } });
    await admin.post(`/customers/${customerRef}/risk-check`);
    const res = await exec.get(`/customers/${customerRef}/risk-check`);
    expect(res.status).toBe(200);
    expect(res.body.data.check).toMatchObject({ risk: 'LOW', successRate: 90 });
    expect(res.body.data.history).toHaveLength(2);
    const older = await exec.get(`/customers/${customerRef}/risk-check?checkId=${res.body.data.history[1].id}`);
    expect(older.body.data.check.risk).toBe('MEDIUM');
    expect((await admin.get(`/customers/${customerRef}`)).body.data.riskCheck).toBe('LOW');
  });

  it('keeps the customer unchanged when the provider fails', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('fetch failed'));
    const res = await admin.post(`/customers/${customerRef}/risk-check`);
    expect(res.status).toBe(502);
    expect(res.body.code).toBe('DELIVERY_LENS_UNREACHABLE');
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: customerRef } })).riskCheck).toBe('LOW');
  });
});

describe('MVP customers', () => {
  it('ranks customers by total paid, excluding cancelled orders', async () => {
    const res = await admin.get('/customers/mvp');
    expect(res.status).toBe(200);
    expect(res.body.meta.total).toBe(3);
    expect(res.body.data.map((c: { name: string }) => c.name)).toEqual(['Salma', 'Karim', 'No Orders']);
    // Karim: 1000 + 100 − 50 paid; the cancelled 500 order is counted but not paid.
    expect(res.body.data[1]).toMatchObject({ totalOrders: 2, cancelledOrders: 1, totalPaid: '1050.00', riskCheck: 'LOW', lastOrderDate: '2026-12-02' });
    expect(res.body.data[2]).toMatchObject({ totalOrders: 0, totalPaid: '0.00', lastOrderDate: '' });
  });

  it('supports search, sorting and pagination', async () => {
    const search = await admin.get('/customers/mvp?search=Karim');
    expect(search.body.data.map((c: { name: string }) => c.name)).toEqual(['Karim']);
    const asc = await admin.get('/customers/mvp?sortBy=totalOrders&sortDir=asc&pageSize=2');
    expect(asc.body.meta).toMatchObject({ total: 3, totalPages: 2 });
    expect(asc.body.data[0].name).toBe('No Orders');
    // Unknown sort keys fall back to total paid.
    const bogus = await admin.get('/customers/mvp?sortBy=password;DROP&sortDir=asc');
    expect(bogus.status).toBe(200);
    expect(bogus.body.data[0].name).toBe('Salma');
  });
});
