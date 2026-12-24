import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { BD_DIVISIONS, districtFromAddress, lookupDistrict } from '../utils/bd-geo';
import { moneyString } from '../utils/money';
import { formatDate } from '../utils/date';

/*
 * District totals behind the Bangladesh heatmap.
 *
 * Orders are grouped by the delivery district recorded on the sale (where the parcel
 * actually went), not the customer's current address, so moving a customer never
 * rewrites history. Spelling is standardized with the same lookup the importer uses,
 * so "Chittagong", "Comilla" and "Bogra" land on their modern districts.
 *
 * Legacy sheets filled in the address but left District blank, so with recorded
 * districts alone the map is nearly empty. When `infer` is on (the default) a row with
 * no district falls back to the district named in its address. Those orders are counted
 * separately and reported in `coverage`, so the map never passes a guess off as a
 * recorded fact.
 */

const CANCELLED = /cancel/i;
const CACHE_MS = 60_000;

export interface DistrictStats {
  district: string;
  division: string;
  customers: number;
  orders: number;
  cancelledOrders: number;
  revenue: string;
  issues: number;
  /** Of `orders`, how many were placed by reading the address rather than a recorded district. */
  inferredOrders: number;
}

interface Bucket {
  district: string;
  division: string;
  customers: Set<string>;
  orders: number;
  cancelledOrders: number;
  revenue: Prisma.Decimal;
  issues: number;
  inferredOrders: number;
}

function blankBuckets(): Map<string, Bucket> {
  const map = new Map<string, Bucket>();
  for (const [division, districts] of Object.entries(BD_DIVISIONS)) {
    for (const district of districts) {
      map.set(district, {
        district,
        division,
        customers: new Set(),
        orders: 0,
        cancelledOrders: 0,
        revenue: new Prisma.Decimal(0),
        issues: 0,
        inferredOrders: 0,
      });
    }
  }
  return map;
}

type SaleRow = {
  deliveryDistrict: string;
  deliveryAddress: string;
  agent: string;
  price: Prisma.Decimal;
  dc: Prisma.Decimal;
  discount: Prisma.Decimal;
  customerId: string;
};

type IssueRow = {
  sale: { deliveryDistrict: string; deliveryAddress: string } | null;
  customer: { district: string; address: string };
};

export type GeoSummary = Awaited<ReturnType<typeof computeGeoSummary>>;

const cache = new Map<string, { value: GeoSummary; at: number }>();

export async function geoSummary(dateFrom?: Date, dateTo?: Date, infer = true) {
  const key = `${dateFrom?.toISOString() ?? ''}|${dateTo?.toISOString() ?? ''}|${infer}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  const value = await computeGeoSummary(dateFrom, dateTo, infer);
  cache.set(key, { value, at: Date.now() });
  // The map is keyed by range; a handful of ranges is all a session uses.
  if (cache.size > 12) cache.delete(cache.keys().next().value as string);
  return value;
}

export function clearGeoCache() {
  cache.clear();
}

async function computeGeoSummary(dateFrom?: Date, dateTo?: Date, infer = true) {
  const dateFilter = dateFrom || dateTo ? { date: { ...(dateFrom ? { gte: dateFrom } : {}), ...(dateTo ? { lte: dateTo } : {}) } } : {};

  const [sales, issues] = await Promise.all([
    prisma.sale.findMany({
      where: dateFilter,
      select: { deliveryDistrict: true, deliveryAddress: true, agent: true, price: true, dc: true, discount: true, customerId: true },
    }),
    prisma.issue.findMany({
      where: dateFilter,
      select: {
        sale: { select: { deliveryDistrict: true, deliveryAddress: true } },
        customer: { select: { district: true, address: true } },
      },
    }),
  ]);

  const buckets = blankBuckets();
  const unmapped = new Map<string, { name: string; orders: number; issues: number; revenue: Prisma.Decimal }>();
  const bumpUnmapped = (raw: string, patch: { orders?: number; issues?: number; revenue?: Prisma.Decimal }) => {
    const name = raw.trim() || '(no district)';
    const row = unmapped.get(name) ?? { name, orders: 0, issues: 0, revenue: new Prisma.Decimal(0) };
    row.orders += patch.orders ?? 0;
    row.issues += patch.issues ?? 0;
    if (patch.revenue) row.revenue = row.revenue.plus(patch.revenue);
    unmapped.set(name, row);
  };

  const coverage = { ordersRecorded: 0, ordersInferred: 0, ordersUnplaced: 0, ordersNoAddress: 0 };

  for (const s of sales as SaleRow[]) {
    const recorded = s.deliveryDistrict.trim();
    let hit = recorded ? lookupDistrict(recorded) : null;
    let inferred = false;

    if (!hit && infer && !recorded) {
      const guess = districtFromAddress(s.deliveryAddress ?? '');
      if (guess) {
        hit = lookupDistrict(guess);
        inferred = Boolean(hit);
      }
    }

    const bucket = hit ? buckets.get(hit.district) : undefined;
    if (!bucket) {
      // A district was written down but is not one of the 64, or nothing could be resolved.
      if (recorded) bumpUnmapped(recorded, { orders: 1, revenue: s.price.plus(s.dc).minus(s.discount) });
      if (!(s.deliveryAddress ?? '').trim()) coverage.ordersNoAddress += 1;
      else coverage.ordersUnplaced += 1;
      continue;
    }

    bucket.orders += 1;
    bucket.customers.add(s.customerId);
    if (inferred) {
      bucket.inferredOrders += 1;
      coverage.ordersInferred += 1;
    } else {
      coverage.ordersRecorded += 1;
    }
    if (CANCELLED.test(s.agent)) bucket.cancelledOrders += 1;
    else bucket.revenue = bucket.revenue.plus(s.price).plus(s.dc).minus(s.discount);
  }

  for (const i of issues as IssueRow[]) {
    const recorded = (i.sale?.deliveryDistrict || i.customer.district || '').trim();
    let hit = recorded ? lookupDistrict(recorded) : null;
    if (!hit && infer && !recorded) {
      const guess = districtFromAddress(i.sale?.deliveryAddress || i.customer.address || '');
      if (guess) hit = lookupDistrict(guess);
    }
    const bucket = hit ? buckets.get(hit.district) : undefined;
    if (!bucket) {
      if (recorded) bumpUnmapped(recorded, { issues: 1 });
      continue;
    }
    bucket.issues += 1;
  }

  const districts: DistrictStats[] = [...buckets.values()]
    .map((b) => ({
      district: b.district,
      division: b.division,
      customers: b.customers.size,
      orders: b.orders,
      cancelledOrders: b.cancelledOrders,
      revenue: moneyString(b.revenue),
      issues: b.issues,
      inferredOrders: b.inferredOrders,
    }))
    .sort((a, b) => a.district.localeCompare(b.district));

  const totalRevenue = [...buckets.values()].reduce((sum, b) => sum.plus(b.revenue), new Prisma.Decimal(0));

  return {
    districts,
    totals: {
      customers: districts.reduce((n, r) => n + r.customers, 0),
      orders: districts.reduce((n, r) => n + r.orders, 0),
      cancelledOrders: districts.reduce((n, r) => n + r.cancelledOrders, 0),
      revenue: moneyString(totalRevenue),
      issues: districts.reduce((n, r) => n + r.issues, 0),
      districtsWithNoOrders: districts.filter((r) => r.orders === 0).length,
    },
    coverage: { ...coverage, totalOrders: sales.length, inferEnabled: infer },
    unmapped: [...unmapped.values()]
      .map((u) => ({ name: u.name, orders: u.orders, issues: u.issues, revenue: moneyString(u.revenue) }))
      .sort((a, b) => b.orders - a.orders)
      .slice(0, 25),
    range: dateFrom || dateTo ? { from: formatDate(dateFrom ?? null), to: formatDate(dateTo ?? null) } : null,
  };
}
