import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../../src/config/prisma';
import { clearGeoCache } from '../../src/services/geo.service';
import { ADMIN, EXEC, loginAs, seedBase, type Client } from './helpers';

let admin: Client;

beforeAll(async () => {
  await seedBase();
  admin = await loginAs(ADMIN);
  const base = { quantity: 1, price: 1000 };
  // Districts recorded explicitly, including a legacy spelling that must fold into Chattogram.
  await admin.post('/main-records', { ...base, date: '2026-12-01', invoice: 'HM-1', name: 'A', phone: '01712345671', address: 'Mirpur 10', district: 'Dhaka' });
  await admin.post('/main-records', { ...base, date: '2026-12-02', invoice: 'HM-2', name: 'B', phone: '01712345672', address: 'Agrabad', district: 'Chittagong' });
  // No district column at all; only the address says where it went.
  await admin.post('/main-records', { ...base, date: '2026-12-03', invoice: 'HM-3', name: 'C', phone: '01712345673', address: 'Uposhahar, D block, Sylhet' });
  // "-gonj" spelling, and a district name earlier in the string that must not win.
  await admin.post('/main-records', { ...base, date: '2026-12-04', invoice: 'HM-4', name: 'D', phone: '01712345674', address: 'Jalalcity, Derai Chandpur Sunamgonj' });
  // Nothing to go on.
  await admin.post('/main-records', { ...base, date: '2026-12-05', invoice: 'HM-5', name: 'E', phone: '01712345675', address: 'House 12, road 3' });
  clearGeoCache();
});

afterAll(() => prisma.$disconnect());

const find = (body: any, district: string) => body.data.districts.find((d: any) => d.district === district);

describe('Heatmap district totals', () => {
  it('always returns all 64 districts so the map can draw in full', async () => {
    const res = await admin.get('/dashboard/geo');
    expect(res.status).toBe(200);
    expect(res.body.data.districts).toHaveLength(64);
    expect(new Set(res.body.data.districts.map((d: any) => d.district)).size).toBe(64);
    expect(find(res.body, 'Bandarban')).toMatchObject({ orders: 0, revenue: '0.00', division: 'Chattogram' });
  });

  it('standardizes a legacy district spelling', async () => {
    const res = await admin.get('/dashboard/geo');
    expect(find(res.body, 'Chattogram').orders).toBe(1);
    // "Chittagong" must not be reported as an unrecognised district.
    expect(res.body.data.unmapped).toEqual([]);
  });

  it('falls back to the address when no district was recorded, and says so', async () => {
    const res = await admin.get('/dashboard/geo');
    expect(find(res.body, 'Sylhet')).toMatchObject({ orders: 1, inferredOrders: 1 });
    // The last district in the string wins, and "-gonj" resolves to "-ganj".
    expect(find(res.body, 'Sunamganj').orders).toBe(1);
    expect(find(res.body, 'Chandpur').orders).toBe(0);
    // A recorded district is never counted as inferred.
    expect(find(res.body, 'Dhaka')).toMatchObject({ orders: 1, inferredOrders: 0 });

    // 2 recorded (Dhaka, Chittagong) + 2 read from the address (Sylhet, Sunamgonj) + 1 with nothing to go on.
    const c = res.body.data.coverage;
    expect(c).toMatchObject({ ordersRecorded: 2, ordersInferred: 2, ordersUnplaced: 1, totalOrders: 5 });
  });

  it('restricts the map to recorded districts when infer is off', async () => {
    clearGeoCache();
    const res = await admin.get('/dashboard/geo?infer=false');
    expect(res.status).toBe(200);
    expect(find(res.body, 'Sylhet').orders).toBe(0);
    expect(find(res.body, 'Dhaka').orders).toBe(1);
    expect(res.body.data.coverage).toMatchObject({ ordersRecorded: 2, ordersInferred: 0 });
    expect(res.body.data.totals.districtsWithNoOrders).toBe(62);
  });

  it('honours the date range', async () => {
    clearGeoCache();
    const res = await admin.get('/dashboard/geo?dateFrom=2026-12-01&dateTo=2026-12-02');
    expect(res.body.data.range).toEqual({ from: '2026-12-01', to: '2026-12-02' });
    expect(res.body.data.totals.orders).toBe(2);
    expect(find(res.body, 'Sylhet').orders).toBe(0);
  });

  it('excludes cancelled orders from revenue but still counts them', async () => {
    await admin.post('/main-records', {
      date: '2026-12-06', invoice: 'HM-6', name: 'F', phone: '01712345676',
      address: 'Mirpur', district: 'Dhaka', quantity: 1, price: 5000, agent: 'Cancelled',
    });
    clearGeoCache();
    const res = await admin.get('/dashboard/geo');
    const dhaka = find(res.body, 'Dhaka');
    expect(dhaka).toMatchObject({ orders: 2, cancelledOrders: 1 });
    expect(Number(dhaka.revenue)).toBe(1000);
  });

  it('is open to any role that can see the dashboard', async () => {
    const exec = await loginAs(EXEC);
    expect((await exec.get('/dashboard/geo')).status).toBe(200);
  });
});
