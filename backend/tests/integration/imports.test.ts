import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { prisma } from '../../src/config/prisma';
import { ADMIN, loginAs, runImport, seedBase, type Client } from './helpers';

let admin: Client;

beforeAll(async () => {
  await seedBase();
  admin = await loginAs(ADMIN);
});
afterAll(() => prisma.$disconnect());

// A legacy Google Sheets export: title rows above the header, aliases (QN), mixed phone formats.
const legacyCsv = [
  'Customer Care Support System',
  '',
  'Customer ID,Date,Invoice,Name,Address,Phone No,QN,Price,DC,Advance,COD,LD,CR,Issue,Risk Check,ISD/OSD,District,Division,Note,Discount',
  'CID200001,01/12/2026,DEMO-1001,Sample Customer,Sample address,01700000001,2,2000,100,150,1900,,DEMO-CR-1,Delivery delay,Low,ISD,Dhaka,Dhaka,Sample order,50',
  ',02/12/2026,DEMO-1002,Sample Customer,Sample address,+8801700000001,1,1200,80,0,1280,,,,Low,ISD,Dhaka,Dhaka,Second order,0',
  ',03/12/2026,DEMO-1003,Sample Customer,New address,1700000001,3,3000,100,100,2900,,DEMO-CR-2,Product exchange request,Low,ISD,Dhaka,Dhaka,Third order,100',
  ',03/12/2026,DEMO-1004,Another Customer,Sample address 2,01800000002,1,750,100,0,850,,,,,OSD,Chittagong,,Sample order,0',
  ',31/02/2026,DEMO-1005,Bad Date,Somewhere,01900000003,1,100,0,0,,,,,,,,,,',
].join('\n');

describe('Main Data bulk upload', () => {
  it('previews accurately and commits customers, sales and issues', async () => {
    const { preview, batch, rows } = await runImport(admin, 'main', 'legacy.csv', legacyCsv);
    expect(preview.counts).toEqual({ CREATED: 4, UPDATED: 0, SKIPPED: 0, CONFLICT: 0, ERROR: 1 });
    expect(batch.counts).toEqual(preview.counts);
    expect(batch.status).toBe('COMPLETED_WITH_ERRORS');
    expect(rows.find((r) => r.rowNumber === 8)?.message).toMatch(/valid date/);

    expect(await prisma.customer.count()).toBe(2);
    expect(await prisma.sale.count()).toBe(4);
    expect(await prisma.issue.count()).toBe(2);
    const preserved = await prisma.customer.findUniqueOrThrow({ where: { customerId: 'CID200001' }, include: { _count: { select: { sales: true, issues: true } } } });
    expect(preserved._count).toEqual({ sales: 3, issues: 2 });
    expect(preserved.address).toBe('New address');
    const other = await prisma.customer.findUniqueOrThrow({ where: { phone: '01800000002' } });
    expect(other.customerId).toBe('CID100001');
    expect(other.district).toBe('Chattogram');
    expect(other.division).toBe('Chattogram');
  });

  it('is idempotent: re-uploading in Skip mode creates nothing', async () => {
    const { batch } = await runImport(admin, 'main', 'legacy-again.csv', legacyCsv);
    expect(batch.counts).toMatchObject({ CREATED: 0, SKIPPED: 4, ERROR: 1 });
    expect(await prisma.customer.count()).toBe(2);
    expect(await prisma.sale.count()).toBe(4);
    expect(await prisma.issue.count()).toBe(2);
  });

  it('updates existing invoices in Update mode and recalculates COD', async () => {
    const csv = ['Invoice,Phone No,Date,Quantity,Price,DC,Advance,Discount', 'DEMO-1002,01700000001,02/12/2026,1,1500,80,0,0'].join('\n');
    const { batch } = await runImport(admin, 'main', 'update.csv', csv, 'UPDATE');
    expect(batch.counts.UPDATED).toBe(1);
    const sale = await prisma.sale.findUniqueOrThrow({ where: { invoice: 'DEMO-1002' } });
    expect(sale.cod.toFixed(2)).toBe('1580.00');
  });

  it('records conflicts and in-file duplicates without saving them', async () => {
    const csv = [
      'Customer ID,Date,Invoice,Name,Phone No,Quantity,Price',
      'CID200001,05/12/2026,C-1,Mismatch,01800000002,1,100', // ID and phone belong to different customers
      ',05/12/2026,C-2,Someone,01811111111,1,100',
      ',05/12/2026,DEMO-1004,Wrong Owner,01700000001,1,100', // invoice of another customer
    ].join('\n');
    const { preview, batch } = await runImport(admin, 'main', 'conflicts.csv', csv);
    expect(preview.counts).toMatchObject({ CONFLICT: 2, CREATED: 1 });
    expect(batch.counts).toMatchObject({ CONFLICT: 2, CREATED: 1 });
    expect(await prisma.sale.findUnique({ where: { invoice: 'C-1' } })).toBeNull();
  });

  it('reads Excel files with numeric phone cells and date cells', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Data');
    ws.addRow(['Date', 'Invoice', 'Name', 'Mobile', 'Qty', 'Amount', 'Delivery Charge']);
    ws.addRow([new Date(Date.UTC(2026, 11, 9)), 'XL-1', 'Excel Customer', 1555123456, 2, 1500.5, 60]);
    const buffer = Buffer.from(await wb.xlsx.writeBuffer());
    const { batch } = await runImport(admin, 'main', 'data.xlsx', buffer as unknown as string);
    expect(batch.counts.CREATED).toBe(1);
    const sale = await prisma.sale.findUniqueOrThrow({ where: { invoice: 'XL-1' }, include: { customer: true } });
    expect(sale.customer.phone).toBe('01555123456');
    expect(sale.date.toISOString().slice(0, 10)).toBe('2026-12-09');
    expect(sale.cod.toFixed(2)).toBe('1560.50');
  });

  it('downloads error rows with the original columns', async () => {
    const latest = await prisma.importBatch.findFirstOrThrow({ where: { fileName: 'legacy.csv' } });
    const res = await admin.get(`/imports/${latest.id}/rows/export?status=ERROR&format=csv`);
    expect(res.status).toBe(200);
    const [header, row] = res.text.replace('﻿', '').trim().split(/\r?\n/);
    expect(header).toContain('Customer ID,Date,Invoice');
    expect(header).toContain('Import Message');
    expect(row).toContain('DEMO-1005');
  });
});

describe('Parallel processing', () => {
  it('keeps one profile per customer when rows are saved in parallel', async () => {
    // 8 customers × 6 interleaved orders; each customer appears with ID + phone, ID only and three phone formats.
    const lines = ['Customer ID,Date,Invoice,Name,Phone No,Quantity,Price,CR,Issue'];
    for (let k = 0; k < 6; k++) {
      for (let c = 0; c < 8; c++) {
        const phone = `0171000${String(c).padStart(4, '0')}`;
        const id = `LEG${500 + c}`;
        const variants: [string, string][] = [
          [id, phone],
          [id, ''],
          ['', `+88${phone}`],
          [id, `88${phone}`],
          ['', phone.slice(1)],
          [id, ''],
        ];
        const [idCol, phoneCol] = variants[k];
        const issue = k === 5 ? `,PAR-CR-${c},Late delivery` : ',,';
        lines.push(`${idCol},0${k + 1}/12/2026,PAR-${c}-${k},Parallel Customer ${c},${phoneCol},1,${500 + k * 10}${issue}`);
      }
    }
    const csv = lines.join('\n');
    const { batch } = await runImport(admin, 'main', 'parallel.csv', csv);
    expect(batch.counts).toMatchObject({ CREATED: 48, CONFLICT: 0, ERROR: 0 });

    const customers = await prisma.customer.findMany({ where: { customerId: { startsWith: 'LEG' } }, include: { _count: { select: { sales: true, issues: true } } } });
    expect(customers).toHaveLength(8);
    for (const c of customers) expect(c._count).toEqual({ sales: 6, issues: 1 });
    // Audit entries are written in batches after each row commits.
    expect(await prisma.auditLog.count({ where: { entity: 'Customer', action: 'CREATE', customerId: { in: customers.map((c) => c.id) } } })).toBe(8);
    expect(await prisma.auditLog.count({ where: { entity: 'Sale', action: 'CREATE', customerId: { in: customers.map((c) => c.id) } } })).toBe(48);

    // Re-upload: every row is recognised as unchanged.
    const again = await runImport(admin, 'main', 'parallel-again.csv', csv);
    expect(again.batch.counts).toMatchObject({ CREATED: 0, SKIPPED: 48, ERROR: 0 });
    expect(await prisma.sale.count({ where: { invoice: { startsWith: 'PAR-' } } })).toBe(48);
  });
});

describe('Agent column', () => {
  it('imports Agent and keeps it when an Update upload leaves the cell blank', async () => {
    const header = 'Date,Invoice,Name,Phone No,Quantity,Price,Agent';
    await runImport(admin, 'main', 'agent.csv', [header, '01/12/2026,AGT-1,Agent Customer,01733330000,1,500,RX'].join('\n'));
    expect((await prisma.sale.findUniqueOrThrow({ where: { invoice: 'AGT-1' } })).agent).toBe('RX');

    const { batch } = await runImport(admin, 'main', 'agent-update.csv', [header, '01/12/2026,AGT-1,Agent Customer,01733330000,1,600,'].join('\n'), 'UPDATE');
    expect(batch.counts.UPDATED).toBe(1);
    const sale = await prisma.sale.findUniqueOrThrow({ where: { invoice: 'AGT-1' } });
    expect(sale.agent).toBe('RX');
    expect(sale.price.toFixed(2)).toBe('600.00');
  });
});

describe('Module uploads', () => {
  it('imports customers, skipping existing ones', async () => {
    const csv = ['Name,Phone,District', 'Existing,01700000001,Dhaka', 'New Person,01999999999,Sylhet'].join('\n');
    const { batch } = await runImport(admin, 'customers', 'customers.csv', csv);
    expect(batch.counts).toMatchObject({ CREATED: 1, SKIPPED: 1 });
    const created = await prisma.customer.findUniqueOrThrow({ where: { phone: '01999999999' } });
    expect(created.division).toBe('Sylhet');
  });

  it('imports issues linked by invoice and skips duplicates', async () => {
    const csv = ['Invoice,Date,Issue,Status,Priority', 'DEMO-1004,10/12/2026,Package damaged,OPEN,HIGH', 'DEMO-1004,10/12/2026,Package damaged,OPEN,HIGH', 'NOPE-1,10/12/2026,Missing,,'].join('\n');
    const { batch } = await runImport(admin, 'issues', 'issues.csv', csv);
    expect(batch.counts).toMatchObject({ CREATED: 1, SKIPPED: 1, ERROR: 1 });
  });

  it('serves Excel and CSV templates', async () => {
    const xlsx = await admin.get('/imports/templates/main?format=xlsx');
    expect(xlsx.status).toBe(200);
    const csv = await admin.get('/imports/templates/main?format=csv');
    expect(csv.text.replace('﻿', '').trim()).toBe(
      'Customer ID,Date,Invoice,Name,Address,Phone No,Quantity,Price,DC,Advance,COD,LD,CR,Issue,Risk Check,ISD/OSD,District,Division,Note,Discount,Agent',
    );
  });
});
