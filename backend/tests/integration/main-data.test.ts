import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../../src/config/prisma';
import { ADMIN, loginAs, seedBase, type Client } from './helpers';

let admin: Client;

beforeAll(async () => {
  await seedBase();
  admin = await loginAs(ADMIN);
});
afterAll(() => prisma.$disconnect());

const baseRow = {
  date: '2026-12-01',
  name: 'Rahima Akter',
  phone: '01712345678',
  address: 'House 5, Road 2, Dhanmondi',
  quantity: 2,
  price: '2000',
  dc: '100',
  advance: '150',
  discount: '50',
  district: 'Dhaka',
  isdOsd: 'ISD',
};

describe('Main Data Management', () => {
  it('creates customer, sale and issue together with a generated Customer ID and server-side COD', async () => {
    const res = await admin.post('/main-records', { ...baseRow, invoice: 'INV-1', cr: 'CR-1', issue: 'Late delivery', cod: '9999' });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ customerId: 'CID100001', invoice: 'INV-1', cod: '1900.00', issue: 'Late delivery', cr: 'CR-1', division: 'Dhaka' });
    expect(res.body.warnings.join(' ')).toMatch(/COD recalculated/);
    expect(await prisma.customer.count()).toBe(1);
    expect(await prisma.sale.count()).toBe(1);
    expect(await prisma.issue.count()).toBe(1);
  });

  it('links repeat orders to the same customer regardless of phone format', async () => {
    for (const [i, phone] of ['+8801712345678', '8801712345678', '1712345678'].entries()) {
      const res = await admin.post('/main-records', { ...baseRow, phone, invoice: `INV-R${i}`, date: `2026-12-0${i + 2}` });
      expect(res.status).toBe(201);
      expect(res.body.data.customerId).toBe('CID100001');
    }
    expect(await prisma.customer.count()).toBe(1);
    expect(await prisma.sale.count()).toBe(4);
  });

  it('rejects duplicate invoices', async () => {
    const res = await admin.post('/main-records', { ...baseRow, invoice: 'INV-1' });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('DUPLICATE_INVOICE');
  });

  it('flags a Customer ID / phone conflict instead of merging', async () => {
    await admin.post('/main-records', { ...baseRow, name: 'Karim', phone: '01812345678', invoice: 'INV-K1' });
    const res = await admin.post('/main-records', { ...baseRow, customerId: 'CID100001', phone: '01812345678', invoice: 'INV-X' });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('CONFLICT');
    expect(await prisma.sale.findUnique({ where: { invoice: 'INV-X' } })).toBeNull();
  });

  it('rejects a negative COD', async () => {
    const res = await admin.post('/main-records', { ...baseRow, invoice: 'INV-NEG', price: '100', dc: '0', advance: '500', discount: '0' });
    expect(res.status).toBe(422);
  });

  it('recalculates COD on inline edits and updates the shared customer profile', async () => {
    const sale = await prisma.sale.findUniqueOrThrow({ where: { invoice: 'INV-R0' } });
    const price = await admin.patch(`/main-records/${sale.id}`, { price: '3000' });
    expect(price.status).toBe(200);
    expect(price.body.data.cod).toBe('2900.00'); // 3000 + 100 − 150 − 50

    const risk = await admin.patch(`/main-records/${sale.id}`, { riskCheck: 'Risky' });
    expect(risk.body.data.riskCheck).toBe('Risky');
    const other = await prisma.sale.findUniqueOrThrow({ where: { invoice: 'INV-1' }, include: { customer: true } });
    expect(other.customer.riskCheck).toBe('Risky');

    const issue = await admin.patch(`/main-records/${sale.id}`, { issue: 'Wrong size' });
    expect(issue.body.data.issue).toBe('Wrong size');
    expect(issue.body.data.issueCount).toBe(1);
  });

  it('rejects unknown fields and a COD-only edit has no effect on stored COD', async () => {
    const sale = await prisma.sale.findUniqueOrThrow({ where: { invoice: 'INV-R1' } });
    expect((await admin.patch(`/main-records/${sale.id}`, { bogus: 1 })).status).toBe(422);
    const res = await admin.patch(`/main-records/${sale.id}`, { cod: '1' });
    expect(res.body.data.cod).toBe('1900.00');
  });

  it('keeps the original delivery address on historical orders', async () => {
    await admin.post('/main-records', { ...baseRow, invoice: 'INV-NEW-ADDR', date: '2026-12-20', address: 'Flat 3B, Mirpur 10' });
    const old = await prisma.sale.findUniqueOrThrow({ where: { invoice: 'INV-1' } });
    expect(old.deliveryAddress).toBe('House 5, Road 2, Dhanmondi');
    const customer = await prisma.customer.findUniqueOrThrow({ where: { customerId: 'CID100001' } });
    expect(customer.address).toBe('Flat 3B, Mirpur 10');
    expect(await prisma.customerAddress.count({ where: { customerId: customer.id } })).toBe(2);
  });

  it('searches, filters, sorts and paginates', async () => {
    const search = await admin.get('/main-records?search=%2B880181');
    expect(search.body.meta.total).toBe(1);
    expect(search.body.data[0].name).toBe('Karim');

    const withIssue = await admin.get('/main-records?hasIssue=yes');
    expect(withIssue.body.data.every((r: { issue: string }) => r.issue)).toBe(true);

    const page = await admin.get('/main-records?page=2&pageSize=2&sortBy=invoice&sortDir=asc');
    expect(page.body.meta).toMatchObject({ page: 2, pageSize: 2, total: 6, totalPages: 3 });

    const range = await admin.get('/main-records?dateFrom=2026-12-02&dateTo=2026-12-03');
    expect(range.body.meta.total).toBe(2);
  });

  it('shows complete history and totals on the customer profile', async () => {
    const customer = await prisma.customer.findUniqueOrThrow({ where: { customerId: 'CID100001' } });
    const res = await admin.get(`/customers/${customer.id}`);
    expect(res.body.data.stats).toMatchObject({ totalOrders: 5, totalIssues: 2, firstOrderDate: '2026-12-01', lastOrderDate: '2026-12-20' });
    const sales = await admin.get(`/customers/${customer.id}/sales`);
    expect(sales.body.meta.total).toBe(5);
    const activity = await admin.get(`/customers/${customer.id}/activity`);
    expect(activity.body.meta.total).toBeGreaterThan(0);
  });

  it('exports filtered and selected records', async () => {
    const csv = await admin.post('/main-records/export', { format: 'csv', scope: 'filtered', filters: { search: 'Karim' } });
    expect(csv.status).toBe(200);
    const lines = csv.text.trim().split(/\r?\n/);
    expect(lines[0]).toContain('Customer ID,Date,Invoice,Name,Address,Phone No');
    expect(lines).toHaveLength(2);

    const sale = await prisma.sale.findUniqueOrThrow({ where: { invoice: 'INV-1' } });
    const selected = await admin.post('/main-records/export', { format: 'csv', scope: 'selected', ids: [sale.id], columns: ['invoice', 'cod'] });
    expect(selected.text.replace('﻿', '').trim().split(/\r?\n/)).toEqual(['Invoice,COD', 'INV-1,1900.00']);

    const xlsx = await admin.post('/main-records/export', { format: 'xlsx', scope: 'all' });
    expect(xlsx.status).toBe(200);
    expect(xlsx.headers['content-type']).toContain('spreadsheetml');
  });

  it('bulk deletes records together with their issues and keeps the customer', async () => {
    const sales = await prisma.sale.findMany({ where: { invoice: { in: ['INV-1', 'INV-R0'] } } });
    const res = await admin.post('/main-records/bulk-delete', { ids: sales.map((s) => s.id) });
    expect(res.status).toBe(200);
    expect(res.body.count).toBe(2);
    expect(await prisma.issue.count()).toBe(0);
    expect(await prisma.customer.count({ where: { customerId: 'CID100001' } })).toBe(1);
  });
  it('stores the agent of each order, filters by it and edits it inline', async () => {
    const a = await admin.post('/main-records', { ...baseRow, phone: '01998887777', invoice: 'AG-1', agent: 'RX' });
    expect(a.status).toBe(201);
    expect(a.body.data.agent).toBe('RX');
    await admin.post('/main-records', { ...baseRow, phone: '01998887777', invoice: 'AG-2', agent: 'Cancelled' });

    const cancelled = await admin.get('/main-records?agent=Cancelled');
    expect(cancelled.body.data.map((r: { invoice: string }) => r.invoice)).toEqual(['AG-2']);

    const edited = await admin.patch(`/main-records/${a.body.data.id}`, { agent: 'MK' });
    expect(edited.body.data.agent).toBe('MK');

    const options = await admin.get('/meta/filter-options');
    expect(options.body.data.agents).toEqual(expect.arrayContaining(['Cancelled', 'MK']));
    const customers = await admin.get('/customers?search=01998887777');
    expect(customers.body.data[0].lastAgent).toBe('Cancelled');
  });
});
