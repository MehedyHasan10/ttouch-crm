import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import type { ExportColumn } from '../utils/spreadsheet';
import { formatDate } from '../utils/date';
import { bucketSeries, chooseBucket, resolveRange, type Bucket } from './dashboard.service';

export const REPORT_TYPES = [
  'sales-by-period',
  'sales-by-district',
  'sales-by-division',
  'sales-by-zone',
  'sales-by-agent',
  'top-customers',
  'issues-by-status',
  'issues-by-period',
  'customer-growth',
] as const;
export type ReportType = (typeof REPORT_TYPES)[number];

export interface ReportResult {
  type: ReportType;
  title: string;
  range: { from: string; to: string; bucket: Bucket };
  columns: ExportColumn[];
  rows: Record<string, string | number>[];
  totals?: Record<string, string | number>;
}

const money = (label: string, key: string): ExportColumn => ({ key, label, type: 'money' });
const num = (label: string, key: string): ExportColumn => ({ key, label, type: 'number' });

const SALES_COLUMNS: ExportColumn[] = [
  num('Orders', 'orders'),
  num('Customers', 'customers'),
  num('Quantity', 'quantity'),
  money('Order Value', 'revenue'),
  money('DC', 'dc'),
  money('Advance', 'advance'),
  money('Discount', 'discount'),
  money('COD', 'cod'),
];

interface SalesAggRow {
  label: string | Date | null;
  orders: number;
  customers: number;
  quantity: number;
  revenue: string;
  dc: string;
  advance: string;
  discount: string;
  cod: string;
}

function salesAgg(groupExpr: Prisma.Sql, from: Date, to: Date) {
  return prisma.$queryRaw<SalesAggRow[]>(Prisma.sql`
    SELECT ${groupExpr} AS label, COUNT(*)::int AS orders, COUNT(DISTINCT "customerId")::int AS customers,
           COALESCE(SUM(quantity), 0)::int AS quantity, COALESCE(SUM(price), 0)::text AS revenue,
           COALESCE(SUM(dc), 0)::text AS dc, COALESCE(SUM(advance), 0)::text AS advance,
           COALESCE(SUM(discount), 0)::text AS discount, COALESCE(SUM(cod), 0)::text AS cod
    FROM "Sale" WHERE "date" BETWEEN ${formatDate(from)}::date AND ${formatDate(to)}::date
    GROUP BY 1`);
}

function normalizeSales(r: SalesAggRow, label: string) {
  return {
    label,
    orders: r.orders,
    customers: r.customers,
    quantity: r.quantity,
    revenue: Number(r.revenue),
    dc: Number(r.dc),
    advance: Number(r.advance),
    discount: Number(r.discount),
    cod: Number(r.cod),
  };
}

function sumColumns(rows: Record<string, string | number>[], keys: string[]) {
  return Object.fromEntries(keys.map((k) => [k, Math.round(rows.reduce((s, r) => s + Number(r[k] ?? 0), 0) * 100) / 100]));
}

export async function getReport(type: ReportType, dateFrom?: Date, dateTo?: Date, groupBy?: Bucket): Promise<ReportResult> {
  const { from, to } = resolveRange(dateFrom, dateTo);
  const bucket = groupBy ?? chooseBucket(from, to);
  const range = { from: formatDate(from), to: formatDate(to), bucket };
  const salesKeys = SALES_COLUMNS.filter((c) => c.key !== 'customers').map((c) => c.key);

  switch (type) {
    case 'sales-by-period': {
      const rows = await salesAgg(Prisma.sql`date_trunc(${bucket}, "date")::date`, from, to);
      const byKey = new Map(rows.map((r) => [formatDate(r.label as Date), r]));
      const out = bucketSeries(from, to, bucket).map((b) => {
        const r = byKey.get(b);
        return r ? normalizeSales(r, b) : { label: b, orders: 0, customers: 0, quantity: 0, revenue: 0, dc: 0, advance: 0, discount: 0, cod: 0 };
      });
      return { type, title: 'Sales by period', range, columns: [{ key: 'label', label: 'Period', type: 'date' }, ...SALES_COLUMNS], rows: out, totals: sumColumns(out, salesKeys) };
    }
    case 'sales-by-district':
    case 'sales-by-division':
    case 'sales-by-zone':
    case 'sales-by-agent': {
      const { column, label } = {
        'sales-by-district': { column: '"deliveryDistrict"', label: 'District' },
        'sales-by-division': { column: '"deliveryDivision"', label: 'Division' },
        'sales-by-zone': { column: '"deliveryIsdOsd"::text', label: 'ISD/OSD' },
        'sales-by-agent': { column: 'agent', label: 'Agent' },
      }[type];
      const rows = (await salesAgg(Prisma.raw(`NULLIF(${column}, '')`), from, to))
        .map((r) => normalizeSales(r, (r.label as string | null) ?? 'Unspecified'))
        .sort((a, b) => b.revenue - a.revenue);
      return {
        type,
        title: `Sales by ${label.toLowerCase()}`,
        range,
        columns: [{ key: 'label', label }, ...SALES_COLUMNS],
        rows,
        totals: sumColumns(rows, salesKeys),
      };
    }
    case 'top-customers': {
      const rows = await prisma.$queryRaw<
        { customerId: string; name: string; phone: string; district: string; orders: number; quantity: number; revenue: string; cod: string; lastOrder: Date }[]
      >(Prisma.sql`
        SELECT c."customerId", c.name, c.phone, c.district, COUNT(s.id)::int AS orders,
               COALESCE(SUM(s.quantity), 0)::int AS quantity, COALESCE(SUM(s.price), 0)::text AS revenue,
               COALESCE(SUM(s.cod), 0)::text AS cod, MAX(s.date) AS "lastOrder"
        FROM "Sale" s JOIN "Customer" c ON c.id = s."customerId"
        WHERE s."date" BETWEEN ${formatDate(from)}::date AND ${formatDate(to)}::date
        GROUP BY c.id ORDER BY SUM(s.price) DESC LIMIT 100`);
      return {
        type,
        title: 'Top customers by order value',
        range,
        columns: [
          { key: 'customerId', label: 'Customer ID' },
          { key: 'name', label: 'Name', width: 24 },
          { key: 'phone', label: 'Phone No' },
          { key: 'district', label: 'District' },
          num('Orders', 'orders'),
          num('Quantity', 'quantity'),
          money('Order Value', 'revenue'),
          money('COD', 'cod'),
          { key: 'lastOrder', label: 'Last Order', type: 'date' },
        ],
        rows: rows.map((r) => ({ ...r, revenue: Number(r.revenue), cod: Number(r.cod), lastOrder: formatDate(r.lastOrder) })),
      };
    }
    case 'issues-by-status': {
      const groups = await prisma.issue.groupBy({ by: ['status', 'priority'], where: { date: { gte: from, lte: to } }, _count: { _all: true } });
      const statuses = ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'];
      const priorities = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'];
      const rows = statuses.map((status) => {
        const row: Record<string, string | number> = { label: status };
        let total = 0;
        for (const p of priorities) {
          const n = groups.find((g) => g.status === status && g.priority === p)?._count._all ?? 0;
          row[p] = n;
          total += n;
        }
        row.total = total;
        return row;
      });
      return {
        type,
        title: 'Issues by status and priority',
        range,
        columns: [{ key: 'label', label: 'Status' }, ...priorities.map((p) => num(p[0] + p.slice(1).toLowerCase(), p)), num('Total', 'total')],
        rows,
        totals: sumColumns(rows, [...priorities, 'total']),
      };
    }
    case 'issues-by-period': {
      const rows = await prisma.$queryRaw<{ label: Date; total: number; open: number; resolved: number }[]>(Prisma.sql`
        SELECT date_trunc(${bucket}, "date")::date AS label, COUNT(*)::int AS total,
               COUNT(*) FILTER (WHERE status IN ('OPEN', 'IN_PROGRESS'))::int AS open,
               COUNT(*) FILTER (WHERE status IN ('RESOLVED', 'CLOSED'))::int AS resolved
        FROM "Issue" WHERE "date" BETWEEN ${formatDate(from)}::date AND ${formatDate(to)}::date GROUP BY 1`);
      const byKey = new Map(rows.map((r) => [formatDate(r.label), r]));
      const out = bucketSeries(from, to, bucket).map((b) => {
        const r = byKey.get(b);
        return { label: b, total: r?.total ?? 0, open: r?.open ?? 0, resolved: r?.resolved ?? 0 };
      });
      return {
        type,
        title: 'Issues by period',
        range,
        columns: [{ key: 'label', label: 'Period', type: 'date' }, num('Issues', 'total'), num('Open', 'open'), num('Resolved / Closed', 'resolved')],
        rows: out,
        totals: sumColumns(out, ['total', 'open', 'resolved']),
      };
    }
    case 'customer-growth': {
      const rows = await prisma.$queryRaw<{ label: Date; created: number }[]>(Prisma.sql`
        SELECT date_trunc(${bucket}, "createdAt")::date AS label, COUNT(*)::int AS created
        FROM "Customer" WHERE "createdAt" >= ${from.toISOString()}::timestamp AND "createdAt" < ${new Date(to.getTime() + 86400000).toISOString()}::timestamp GROUP BY 1`);
      const before = await prisma.customer.count({ where: { createdAt: { lt: from } } });
      const byKey = new Map(rows.map((r) => [formatDate(r.label), r.created]));
      let running = before;
      const out = bucketSeries(from, to, bucket).map((b) => {
        const created = byKey.get(b) ?? 0;
        running += created;
        return { label: b, created, total: running };
      });
      return {
        type,
        title: 'Customer growth',
        range,
        columns: [{ key: 'label', label: 'Period', type: 'date' }, num('New customers', 'created'), num('Total customers', 'total')],
        rows: out,
        totals: { created: out.reduce((s, r) => s + r.created, 0) },
      };
    }
  }
}
