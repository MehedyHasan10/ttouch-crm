import { Prisma, type Customer, type IsdOsd } from '@prisma/client';
import { prisma } from '../config/prisma';
import { OPEN_ISSUE_STATUSES } from '../config/constants';
import type { ActorContext, Paginated } from '../types';
import type { CustomerCreateInput, CustomerUpdateInput } from '../validators/record.validator';
import type { CustomerListQuery } from '../validators/list.validator';
import { ConflictError, notFound } from '../utils/http-error';
import { buildMeta } from '../utils/pagination';
import { customerDto } from '../utils/serializers';
import { normalizeLocation } from '../utils/bd-geo';
import { addDays, formatDate, todayUtc } from '../utils/date';
import { moneyString } from '../utils/money';
import { normalizePhone } from '../utils/phone';
import { normalizeKey } from '../utils/strings';
import { diffFields, writeAudit } from './audit.service';
import { createCustomer, recordAddress, setPrimaryPhone } from './customer-identity.service';
import { customerSearchConditions, dateFilter } from './sale.service';

/* ───────────────────────── Listing ───────────────────────── */

const CUSTOMER_SORT: Record<string, (dir: Prisma.SortOrder) => Prisma.CustomerOrderByWithRelationInput> = {
  customerId: (dir) => ({ customerId: dir }),
  name: (dir) => ({ name: dir }),
  phone: (dir) => ({ phone: dir }),
  address: (dir) => ({ address: dir }),
  ld: (dir) => ({ ld: dir }),
  riskCheck: (dir) => ({ riskCheck: dir }),
  isdOsd: (dir) => ({ isdOsd: dir }),
  district: (dir) => ({ district: dir }),
  division: (dir) => ({ division: dir }),
  totalOrders: (dir) => ({ sales: { _count: dir } }),
  totalIssues: (dir) => ({ issues: { _count: dir } }),
  createdAt: (dir) => ({ createdAt: dir }),
  updatedAt: (dir) => ({ updatedAt: dir }),
};

export function buildCustomerWhere(q: Partial<CustomerListQuery>): Prisma.CustomerWhereInput {
  const and: Prisma.CustomerWhereInput[] = [];
  if (q.search) {
    and.push({
      OR: [
        ...customerSearchConditions(q.search),
        { address: { contains: q.search, mode: 'insensitive' } },
        { sales: { some: { invoice: { contains: q.search, mode: 'insensitive' } } } },
      ],
    });
  }
  const created = dateFilter(q.dateFrom, q.dateTo ? addDays(q.dateTo, 1) : undefined);
  if (created) and.push({ createdAt: { ...(created.gte ? { gte: created.gte } : {}), ...(created.lte ? { lt: created.lte } : {}) } });
  if (q.district?.length) and.push({ district: { in: q.district } });
  if (q.division?.length) and.push({ division: { in: q.division } });
  if (q.riskCheck?.length) and.push({ riskCheck: { in: q.riskCheck } });
  if (q.isdOsd?.length) and.push({ isdOsd: { in: q.isdOsd as IsdOsd[] } });
  const recent = addDays(todayUtc(), -90);
  switch (q.activity) {
    case 'new':
      and.push({ createdAt: { gte: addDays(todayUtc(), -30) } });
      break;
    case 'active':
      and.push({ sales: { some: { date: { gte: recent } } } });
      break;
    case 'inactive':
      and.push({ sales: { some: {} } }, { sales: { none: { date: { gte: recent } } } });
      break;
    case 'no_orders':
      and.push({ sales: { none: {} } });
      break;
    case 'open_issues':
      and.push({ issues: { some: { status: { in: [...OPEN_ISSUE_STATUSES] } } } });
      break;
  }
  return and.length ? { AND: and } : {};
}

export function customerOrderBy(sortBy?: string, sortDir: Prisma.SortOrder = 'desc'): Prisma.CustomerOrderByWithRelationInput[] {
  const primary = sortBy && CUSTOMER_SORT[sortBy] ? CUSTOMER_SORT[sortBy](sortDir) : { createdAt: sortDir };
  return [primary, { id: 'desc' }];
}

/** Per-customer order/issue totals for a set of customers (one grouped query each). */
export async function customerTotals(ids: string[]) {
  if (!ids.length) return new Map<string, ReturnType<typeof emptyTotals>>();
  const [sales, issues, openIssues] = await Promise.all([
    prisma.sale.groupBy({
      by: ['customerId'],
      where: { customerId: { in: ids } },
      _count: { _all: true },
      _sum: { quantity: true, price: true, cod: true },
      _max: { date: true },
    }),
    prisma.issue.groupBy({ by: ['customerId'], where: { customerId: { in: ids } }, _count: { _all: true } }),
    prisma.issue.groupBy({
      by: ['customerId'],
      where: { customerId: { in: ids }, status: { in: [...OPEN_ISSUE_STATUSES] } },
      _count: { _all: true },
    }),
  ]);
  // Agent of each customer's most recent order.
  const latest = await prisma.sale.findMany({
    where: { customerId: { in: ids } },
    orderBy: [{ customerId: 'asc' }, { date: 'desc' }, { salesNo: 'desc' }],
    distinct: ['customerId'],
    select: { customerId: true, agent: true },
  });
  const map = new Map(ids.map((id) => [id, emptyTotals()]));
  for (const l of latest) map.get(l.customerId)!.lastAgent = l.agent;
  for (const s of sales) {
    Object.assign(map.get(s.customerId)!, {
      totalOrders: s._count._all,
      totalQuantity: s._sum.quantity ?? 0,
      totalOrderValue: moneyString(s._sum.price),
      totalCod: moneyString(s._sum.cod),
      lastOrderDate: formatDate(s._max.date),
    });
  }
  for (const i of issues) map.get(i.customerId)!.totalIssues = i._count._all;
  for (const i of openIssues) map.get(i.customerId)!.openIssues = i._count._all;
  return map;
}

function emptyTotals() {
  return { totalOrders: 0, totalQuantity: 0, totalOrderValue: '0.00', totalCod: '0.00', lastOrderDate: '', lastAgent: '', totalIssues: 0, openIssues: 0 };
}

export async function listCustomers(q: CustomerListQuery): Promise<Paginated<unknown>> {
  const where = buildCustomerWhere(q);
  const [total, rows] = await Promise.all([
    prisma.customer.count({ where }),
    prisma.customer.findMany({
      where,
      orderBy: customerOrderBy(q.sortBy, q.sortDir),
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
    }),
  ]);
  const totals = await customerTotals(rows.map((r) => r.id));
  return {
    data: rows.map((c) => ({ ...customerDto(c), ...totals.get(c.id)! })),
    meta: buildMeta(q.page, q.pageSize, total),
  };
}

/* ───────────────────────── MVP customers ───────────────────────── */

/** Orders whose Agent column marks them as cancelled are not counted as paid. */
const CANCELLED_AGENT = '%cancel%';

const MVP_SORT: Record<string, string> = {
  totalPaid: '"totalPaid"',
  totalOrders: '"totalOrders"',
  cancelledOrders: '"cancelledOrders"',
  lastOrderDate: '"lastOrderDate"',
  customerId: 'c."customerId"',
  name: 'c."name"',
  phone: 'c."phone"',
  address: 'c."address"',
  district: 'c."district"',
  riskCheck: 'c."riskCheck"',
  riskSuccessRate: 'c."riskSuccessRate"',
};

/**
 * Customers ranked by what they have paid: Price + DC − Discount (= Advance + COD) over their orders,
 * excluding cancelled orders. Accepts the same search and filters as the customer list.
 */
export async function listMvpCustomers(q: CustomerListQuery): Promise<Paginated<unknown>> {
  const where = buildCustomerWhere(q);
  const filtered = Object.keys(where).length > 0;
  const ids = filtered ? (await prisma.customer.findMany({ where, select: { id: true } })).map((c) => c.id) : null;
  const total = ids ? ids.length : await prisma.customer.count();
  if (total === 0) return { data: [], meta: buildMeta(q.page, q.pageSize, 0) };

  const sortColumn = MVP_SORT[q.sortBy ?? ''] ?? MVP_SORT.totalPaid;
  const dir = q.sortBy && MVP_SORT[q.sortBy] ? (q.sortDir === 'asc' ? 'ASC' : 'DESC') : 'DESC';
  const ranked = await prisma.$queryRaw<{ id: string; totalOrders: number; cancelledOrders: number; totalPaid: string; lastOrderDate: Date | null }[]>`
    SELECT c."id",
           COALESCE(s.orders, 0)::int AS "totalOrders",
           COALESCE(s.cancelled, 0)::int AS "cancelledOrders",
           COALESCE(s.paid, 0)::numeric(16, 2) AS "totalPaid",
           s.last_date AS "lastOrderDate"
    FROM "Customer" c
    LEFT JOIN (
      SELECT "customerId",
             COUNT(*) AS orders,
             COUNT(*) FILTER (WHERE "agent" ILIKE ${CANCELLED_AGENT}) AS cancelled,
             SUM("price" + "dc" - "discount") FILTER (WHERE "agent" NOT ILIKE ${CANCELLED_AGENT}) AS paid,
             MAX("date") AS last_date
      FROM "Sale"
      GROUP BY "customerId"
    ) s ON s."customerId" = c."id"
    ${ids ? Prisma.sql`WHERE c."id" = ANY(${ids}::text[])` : Prisma.empty}
    ORDER BY ${Prisma.raw(sortColumn)} ${Prisma.raw(dir)} NULLS LAST, c."id" DESC
    LIMIT ${q.pageSize}::int OFFSET ${(q.page - 1) * q.pageSize}::int`;

  const customers = await prisma.customer.findMany({ where: { id: { in: ranked.map((r) => r.id) } } });
  const byId = new Map(customers.map((c) => [c.id, c]));
  return {
    data: ranked
      .filter((r) => byId.has(r.id))
      .map((r) => ({
        ...customerDto(byId.get(r.id)!),
        totalOrders: r.totalOrders,
        cancelledOrders: r.cancelledOrders,
        totalPaid: moneyString(r.totalPaid),
        lastOrderDate: formatDate(r.lastOrderDate),
      })),
    meta: buildMeta(q.page, q.pageSize, total),
  };
}

/** Quick search for customer pickers (by Customer ID, name, phone or invoice). */
export async function searchCustomers(query: string, limit = 10) {
  const q = query.trim();
  if (!q) return [];
  const rows = await prisma.customer.findMany({
    where: { OR: [...customerSearchConditions(q), { sales: { some: { invoice: { equals: q, mode: 'insensitive' } } } }] },
    orderBy: { updatedAt: 'desc' },
    take: limit,
  });
  return rows.map(customerDto);
}

/** Exact lookup by phone (any format) or Customer ID — used to auto-fill forms. */
export async function lookupCustomer(params: { phone?: string; customerId?: string }) {
  let customer: Customer | null = null;
  if (params.phone) {
    const phone = normalizePhone(params.phone);
    if (phone) customer = (await prisma.customerPhone.findUnique({ where: { phone }, include: { customer: true } }))?.customer ?? null;
  }
  if (!customer && params.customerId) {
    const id = params.customerId.trim().toUpperCase();
    customer =
      (await prisma.customer.findUnique({ where: { customerId: id } })) ??
      (await prisma.customerIdAlias.findUnique({ where: { alias: id }, include: { customer: true } }))?.customer ??
      null;
  }
  if (!customer) return null;
  const totals = (await customerTotals([customer.id])).get(customer.id)!;
  return { ...customerDto(customer), ...totals };
}

/* ───────────────────────── Profile & history ───────────────────────── */

async function requireCustomer(id: string) {
  const customer = await prisma.customer.findUnique({ where: { id } });
  if (!customer) throw notFound('Customer not found');
  return customer;
}

export async function getCustomerProfile(id: string) {
  const customer = await prisma.customer.findUnique({
    where: { id },
    include: { phones: { orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }] }, aliases: true },
  });
  if (!customer) throw notFound('Customer not found');
  const [agg, issueGroups] = await Promise.all([
    prisma.sale.aggregate({
      where: { customerId: id },
      _count: { _all: true },
      _sum: { quantity: true, price: true, discount: true, dc: true, advance: true, cod: true },
      _min: { date: true },
      _max: { date: true },
    }),
    prisma.issue.groupBy({ by: ['status'], where: { customerId: id }, _count: { _all: true } }),
  ]);
  const issuesByStatus = Object.fromEntries(issueGroups.map((g) => [g.status, g._count._all]));
  const totalIssues = issueGroups.reduce((n, g) => n + g._count._all, 0);
  return {
    ...customerDto(customer),
    phones: customer.phones.map((p) => ({
      id: p.id,
      phone: p.phone,
      isPrimary: p.isPrimary,
      source: p.source,
      createdAt: p.createdAt.toISOString(),
      lastUsedAt: p.lastUsedAt.toISOString(),
    })),
    aliases: customer.aliases.map((a) => a.alias),
    stats: {
      totalOrders: agg._count._all,
      totalQuantity: agg._sum.quantity ?? 0,
      totalOrderValue: moneyString(agg._sum.price),
      totalDiscount: moneyString(agg._sum.discount),
      totalDc: moneyString(agg._sum.dc),
      totalAdvance: moneyString(agg._sum.advance),
      totalCod: moneyString(agg._sum.cod),
      totalIssues,
      openIssues: (issuesByStatus.OPEN ?? 0) + (issuesByStatus.IN_PROGRESS ?? 0),
      issuesByStatus,
      firstOrderDate: formatDate(agg._min.date),
      lastOrderDate: formatDate(agg._max.date),
    },
  };
}

export async function getCustomerAddresses(id: string) {
  await requireCustomer(id);
  const [addresses, phones] = await Promise.all([
    prisma.customerAddress.findMany({ where: { customerId: id }, orderBy: [{ isCurrent: 'desc' }, { lastUsedAt: 'desc' }] }),
    prisma.customerPhone.findMany({ where: { customerId: id }, orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }] }),
  ]);
  const usage = await prisma.sale.groupBy({
    by: ['deliveryAddress'],
    where: { customerId: id },
    _count: { _all: true },
    _max: { date: true },
  });
  const usageByKey = new Map(usage.map((u) => [normalizeKey(u.deliveryAddress), u]));
  return {
    addresses: addresses.map((a) => {
      const u = usageByKey.get(normalizeKey(a.address));
      return {
        id: a.id,
        address: a.address,
        district: a.district,
        division: a.division,
        isdOsd: a.isdOsd,
        isCurrent: a.isCurrent,
        source: a.source,
        orders: u?._count._all ?? 0,
        lastOrderDate: formatDate(u?._max.date ?? null),
        createdAt: a.createdAt.toISOString(),
        lastUsedAt: a.lastUsedAt.toISOString(),
      };
    }),
    phones: phones.map((p) => ({
      id: p.id,
      phone: p.phone,
      isPrimary: p.isPrimary,
      source: p.source,
      createdAt: p.createdAt.toISOString(),
      lastUsedAt: p.lastUsedAt.toISOString(),
    })),
  };
}

/* ───────────────────────── Mutations ───────────────────────── */

export async function createCustomerManual(input: CustomerCreateInput, actor: ActorContext) {
  return prisma.$transaction(async (tx) => {
    const customer = await createCustomer(tx, input, 'MANUAL', actor);
    return customerDto(customer);
  });
}

export async function updateCustomer(id: string, input: CustomerUpdateInput, actor: ActorContext) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.customer.findUnique({ where: { id } });
    if (!existing) throw notFound('Customer not found');
    let customer = existing;
    const changes: Record<string, { from: unknown; to: unknown }> = {};

    if (input.phone && input.phone !== customer.phone) {
      await setPrimaryPhone(tx, customer, input.phone, 'MANUAL');
      changes.phone = { from: customer.phone, to: input.phone };
      customer = { ...customer, phone: input.phone };
    }

    if (input.alternatePhones) {
      const desired = new Set(input.alternatePhones.filter((p) => p !== customer.phone));
      const current = await tx.customerPhone.findMany({ where: { customerId: id, isPrimary: false } });
      for (const p of current) if (!desired.has(p.phone)) await tx.customerPhone.delete({ where: { id: p.id } });
      for (const phone of desired) {
        const owner = await tx.customerPhone.findUnique({ where: { phone }, include: { customer: true } });
        if (owner && owner.customerId !== id) {
          throw new ConflictError(`Phone ${phone} already belongs to customer ${owner.customer.customerId} (${owner.customer.name})`);
        }
        if (!owner) await tx.customerPhone.create({ data: { customerId: id, phone, isPrimary: false, source: 'MANUAL' } });
      }
      const before = current.map((p) => p.phone).sort();
      const after = [...desired].sort();
      if (JSON.stringify(before) !== JSON.stringify(after)) changes.alternatePhones = { from: before, to: after };
    }

    const loc = normalizeLocation(input.district ?? customer.district, input.division ?? (input.district !== undefined ? '' : customer.division));
    const data: Prisma.CustomerUpdateInput = {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.address !== undefined ? { address: input.address } : {}),
      ...(input.ld !== undefined ? { ld: input.ld } : {}),
      ...(input.riskCheck !== undefined ? { riskCheck: input.riskCheck } : {}),
      ...(input.isdOsd !== undefined ? { isdOsd: input.isdOsd } : {}),
      ...(input.district !== undefined ? { district: loc.district } : {}),
      ...(input.division !== undefined || input.district !== undefined ? { division: loc.division } : {}),
    };
    const updated = Object.keys(data).length ? await tx.customer.update({ where: { id }, data }) : customer;
    Object.assign(
      changes,
      diffFields(existing as unknown as Record<string, unknown>, updated as unknown as Record<string, unknown>, [
        'name', 'address', 'ld', 'riskCheck', 'isdOsd', 'district', 'division',
      ]),
    );
    if (input.address !== undefined && updated.address && updated.address !== existing.address) {
      await recordAddress(tx, id, { address: updated.address, district: updated.district, division: updated.division, isdOsd: updated.isdOsd }, 'MANUAL', true);
    }
    if (Object.keys(changes).length) {
      await writeAudit(tx, actor, {
        action: 'UPDATE',
        entity: 'Customer',
        entityId: id,
        customerId: id,
        summary: `Updated customer ${updated.customerId}`,
        changes,
      });
    }
    return customerDto(updated);
  });
}

export async function deleteCustomers(ids: string[], actor: ActorContext): Promise<number> {
  return prisma.$transaction(async (tx) => {
    const customers = await tx.customer.findMany({
      where: { id: { in: ids } },
      include: { _count: { select: { sales: true, issues: true } } },
    });
    if (!customers.length) throw notFound('No matching customers found');
    const blocked = customers.filter((c) => c._count.sales || c._count.issues);
    if (blocked.length) {
      const c = blocked[0];
      throw new ConflictError(
        `${c.customerId} has ${c._count.sales} order(s) and ${c._count.issues} issue(s). Delete those records or merge the customer instead.` +
          (blocked.length > 1 ? ` (${blocked.length} selected customers have linked records)` : ''),
      );
    }
    await tx.customer.deleteMany({ where: { id: { in: customers.map((c) => c.id) } } });
    for (const c of customers) {
      await writeAudit(tx, actor, {
        action: 'DELETE',
        entity: 'Customer',
        entityId: c.id,
        customerId: c.id,
        summary: `Deleted customer ${c.customerId} (${c.name})`,
        changes: { snapshot: customerDto(c) },
      });
    }
    return customers.length;
  });
}

/* ───────────────────────── Duplicate detection ───────────────────────── */

interface DuplicateGroupRow {
  reason: string;
  ids: string[];
}

/**
 * Possible duplicate profiles (phones are unique, so these are customers with
 * different numbers): same normalized address, or same name in the same district.
 */
export async function findDuplicateGroups(limit = 100) {
  const groups = await prisma.$queryRaw<DuplicateGroupRow[]>(Prisma.sql`
    WITH n AS (
      SELECT id,
             lower(regexp_replace(trim(name), '\s+', ' ', 'g')) AS name_key,
             lower(district) AS district_key,
             lower(regexp_replace(address, '[^[:alnum:]]+', '', 'g')) AS address_key
      FROM "Customer"
    )
    SELECT * FROM (
      SELECT 'Same address' AS reason, array_agg(id ORDER BY id) AS ids
      FROM n WHERE length(address_key) >= 10 GROUP BY address_key HAVING count(*) > 1
      UNION ALL
      SELECT 'Same name and district' AS reason, array_agg(id ORDER BY id) AS ids
      FROM n WHERE name_key <> '' AND district_key <> '' GROUP BY name_key, district_key HAVING count(*) > 1
    ) g
    ORDER BY cardinality(ids) DESC
    LIMIT ${limit}`);

  const seen = new Set<string>();
  const unique = groups.filter((g) => {
    const key = g.ids.join(',');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const allIds = [...new Set(unique.flatMap((g) => g.ids))];
  const [customers, totals] = await Promise.all([
    prisma.customer.findMany({ where: { id: { in: allIds } } }),
    customerTotals(allIds),
  ]);
  const byId = new Map(customers.map((c) => [c.id, c]));
  return unique.map((g) => ({
    reason: g.reason,
    customers: g.ids.filter((id) => byId.has(id)).map((id) => ({ ...customerDto(byId.get(id)!), ...totals.get(id)! })),
  }));
}

/** Warns about likely duplicates before a customer is created manually. */
export async function checkPotentialDuplicates(input: { name?: string; phone?: string; address?: string; district?: string }) {
  const phone = input.phone ? normalizePhone(input.phone) : null;
  const conditions: Prisma.CustomerWhereInput[] = [];
  if (phone) conditions.push({ phones: { some: { phone } } });
  if (input.name && input.name.trim().length >= 3) {
    conditions.push({
      name: { equals: input.name.trim(), mode: 'insensitive' },
      ...(input.district ? { district: { equals: input.district.trim(), mode: 'insensitive' } } : {}),
    });
  }
  if (input.address && input.address.trim().length >= 10) {
    conditions.push({ address: { equals: input.address.trim(), mode: 'insensitive' } });
  }
  if (!conditions.length) return [];
  const rows = await prisma.customer.findMany({ where: { OR: conditions }, take: 10, include: { phones: true } });
  return rows.map((c) => ({
    ...customerDto(c),
    matchReason:
      phone && c.phones.some((p) => p.phone === phone)
        ? 'Same phone number'
        : input.address && c.address.toLowerCase() === input.address.trim().toLowerCase()
          ? 'Same address'
          : 'Same name',
  }));
}

/* ───────────────────────── Filter options ───────────────────────── */

export async function customerFilterOptions() {
  const [districts, divisions, risks, saleDistricts, agents] = await Promise.all([
    prisma.customer.findMany({ where: { district: { not: '' } }, distinct: ['district'], select: { district: true }, orderBy: { district: 'asc' } }),
    prisma.customer.findMany({ where: { division: { not: '' } }, distinct: ['division'], select: { division: true }, orderBy: { division: 'asc' } }),
    prisma.customer.findMany({ where: { riskCheck: { not: '' } }, distinct: ['riskCheck'], select: { riskCheck: true }, orderBy: { riskCheck: 'asc' } }),
    prisma.sale.findMany({ where: { deliveryDistrict: { not: '' } }, distinct: ['deliveryDistrict'], select: { deliveryDistrict: true } }),
    prisma.sale.groupBy({ by: ['agent'], where: { agent: { not: '' } }, orderBy: { agent: 'asc' } }),
  ]);
  const allDistricts = new Set([...districts.map((d) => d.district), ...saleDistricts.map((d) => d.deliveryDistrict)]);
  return {
    districts: [...allDistricts].sort((a, b) => a.localeCompare(b)),
    divisions: divisions.map((d) => d.division),
    riskChecks: risks.map((r) => r.riskCheck),
    agents: agents.map((a) => a.agent),
  };
}

