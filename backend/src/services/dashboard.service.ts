import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { OPEN_ISSUE_STATUSES } from '../config/constants';
import { addDays, formatDate, todayUtc } from '../utils/date';
import { moneyString } from '../utils/money';
import { issueDto, saleDto } from '../utils/serializers';

export type Bucket = 'day' | 'week' | 'month';

export function chooseBucket(from: Date, to: Date): Bucket {
  const days = (to.getTime() - from.getTime()) / 86400000;
  if (days <= 62) return 'day';
  if (days <= 366) return 'week';
  return 'month';
}

function bucketStart(d: Date, bucket: Bucket): Date {
  if (bucket === 'day') return d;
  if (bucket === 'month') return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
  const dow = (d.getUTCDay() + 6) % 7; // ISO week starts on Monday (matches date_trunc)
  return addDays(d, -dow);
}

function nextBucket(d: Date, bucket: Bucket): Date {
  if (bucket === 'day') return addDays(d, 1);
  if (bucket === 'week') return addDays(d, 7);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
}

/** All bucket start dates between from and to, so charts show gaps as zero. */
export function bucketSeries(from: Date, to: Date, bucket: Bucket): string[] {
  const out: string[] = [];
  for (let d = bucketStart(from, bucket); d <= to; d = nextBucket(d, bucket)) out.push(formatDate(d));
  return out;
}

export function resolveRange(dateFrom?: Date, dateTo?: Date) {
  const to = dateTo ?? todayUtc();
  const from = dateFrom ?? addDays(to, -29);
  return from <= to ? { from, to } : { from: to, to: from };
}

function pctChange(current: number, previous: number): number | null {
  if (!previous) return current ? null : 0;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

export async function dashboardSummary(dateFrom?: Date, dateTo?: Date) {
  const { from, to } = resolveRange(dateFrom, dateTo);
  const span = Math.round((to.getTime() - from.getTime()) / 86400000) + 1;
  const prevTo = addDays(from, -1);
  const prevFrom = addDays(prevTo, -(span - 1));
  const inRange = { date: { gte: from, lte: to } };
  const bucket = chooseBucket(from, to);

  const [
    totalCustomers,
    totalSales,
    totalIssues,
    openIssues,
    current,
    previous,
    newCustomers,
    prevNewCustomers,
    issuesInRange,
    trendRows,
    issueStatus,
    districts,
    divisions,
    isdOsd,
    recentSales,
    recentIssues,
  ] = await Promise.all([
    prisma.customer.count(),
    prisma.sale.count(),
    prisma.issue.count(),
    prisma.issue.count({ where: { status: { in: [...OPEN_ISSUE_STATUSES] } } }),
    prisma.sale.aggregate({ where: inRange, _count: { _all: true }, _sum: { price: true, cod: true, quantity: true, discount: true, dc: true, advance: true } }),
    prisma.sale.aggregate({ where: { date: { gte: prevFrom, lte: prevTo } }, _count: { _all: true }, _sum: { price: true } }),
    prisma.customer.count({ where: { createdAt: { gte: from, lt: addDays(to, 1) } } }),
    prisma.customer.count({ where: { createdAt: { gte: prevFrom, lt: from } } }),
    prisma.issue.count({ where: inRange }),
    prisma.$queryRaw<{ bucket: Date; orders: number; revenue: string; cod: string }[]>(Prisma.sql`
      SELECT date_trunc(${bucket}, "date")::date AS bucket, COUNT(*)::int AS orders,
             COALESCE(SUM(price), 0)::text AS revenue, COALESCE(SUM(cod), 0)::text AS cod
      FROM "Sale" WHERE "date" BETWEEN ${formatDate(from)}::date AND ${formatDate(to)}::date
      GROUP BY 1 ORDER BY 1`),
    prisma.issue.groupBy({ by: ['status'], where: inRange, _count: { _all: true } }),
    prisma.sale.groupBy({
      by: ['deliveryDistrict'],
      where: inRange,
      _count: { _all: true },
      _sum: { price: true },
      orderBy: { _sum: { price: 'desc' } },
      take: 8,
    }),
    prisma.sale.groupBy({ by: ['deliveryDivision'], where: inRange, _count: { _all: true }, _sum: { price: true } }),
    prisma.sale.groupBy({ by: ['deliveryIsdOsd'], where: inRange, _count: { _all: true }, _sum: { price: true } }),
    prisma.sale.findMany({ take: 8, orderBy: [{ createdAt: 'desc' }], include: { customer: true } }),
    prisma.issue.findMany({
      take: 6,
      where: { status: { in: [...OPEN_ISSUE_STATUSES] } },
      orderBy: [{ createdAt: 'desc' }],
      include: { customer: true, sale: true, assignedTo: { select: { id: true, name: true } } },
    }),
  ]);

  const trendMap = new Map(trendRows.map((r) => [formatDate(r.bucket), r]));
  const orders = current._count._all;
  const revenue = Number(current._sum.price ?? 0);
  return {
    range: { from: formatDate(from), to: formatDate(to), bucket },
    totals: { customers: totalCustomers, sales: totalSales, issues: totalIssues, openIssues },
    period: {
      orders,
      revenue: moneyString(current._sum.price),
      cod: moneyString(current._sum.cod),
      quantity: current._sum.quantity ?? 0,
      discount: moneyString(current._sum.discount),
      dc: moneyString(current._sum.dc),
      advance: moneyString(current._sum.advance),
      averageOrderValue: moneyString(orders ? revenue / orders : 0),
      newCustomers,
      issues: issuesInRange,
      change: {
        orders: pctChange(orders, previous._count._all),
        revenue: pctChange(revenue, Number(previous._sum.price ?? 0)),
        newCustomers: pctChange(newCustomers, prevNewCustomers),
      },
    },
    trend: bucketSeries(from, to, bucket).map((b) => {
      const r = trendMap.get(b);
      return { bucket: b, orders: r?.orders ?? 0, revenue: Number(r?.revenue ?? 0), cod: Number(r?.cod ?? 0) };
    }),
    issuesByStatus: ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'].map((status) => ({
      status,
      count: issueStatus.find((s) => s.status === status)?._count._all ?? 0,
    })),
    topDistricts: districts.map((d) => ({ name: d.deliveryDistrict || 'Unspecified', orders: d._count._all, revenue: Number(d._sum.price ?? 0) })),
    divisions: divisions
      .map((d) => ({ name: d.deliveryDivision || 'Unspecified', orders: d._count._all, revenue: Number(d._sum.price ?? 0) }))
      .sort((a, b) => b.revenue - a.revenue),
    isdOsd: isdOsd.map((d) => ({ name: d.deliveryIsdOsd ?? 'Unspecified', orders: d._count._all, revenue: Number(d._sum.price ?? 0) })),
    recentSales: recentSales.map(saleDto),
    recentIssues: recentIssues.map(issueDto),
  };
}
