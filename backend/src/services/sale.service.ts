import { Prisma, type Customer, type IsdOsd, type RecordSource, type Sale } from '@prisma/client';
import { prisma, type Tx } from '../config/prisma';
import { hasPermission } from '../config/permissions';
import type { ActorContext, Paginated } from '../types';
import type { SaleCreateInput, SaleUpdateInput } from '../validators/record.validator';
import type { SaleListQuery } from '../validators/list.validator';
import { AppError, ConflictError, forbidden, notFound, validationError } from '../utils/http-error';
import { calculateCod, moneyString, type Decimal } from '../utils/money';
import { normalizeLocation } from '../utils/bd-geo';
import { buildMeta } from '../utils/pagination';
import { saleDto, formatSalesNo } from '../utils/serializers';
import { phoneSearchFragment } from '../utils/phone';
import { formatDate } from '../utils/date';
import { diffFields, writeAudit } from './audit.service';
import {
  applyCustomerDetails,
  createCustomer,
  findById,
  findByPhone,
  recordAddress,
  type DetailPolicy,
} from './customer-identity.service';

/* ───────────────────────── Shared sale core ───────────────────────── */

export interface SaleAmounts {
  quantity: number;
  price: Decimal;
  dc?: Decimal;
  advance?: Decimal;
  discount?: Decimal;
  /** Optional COD supplied by a client or spreadsheet; compared, never stored. */
  cod?: Decimal;
}

export interface DeliveryInput {
  address?: string;
  district?: string;
  division?: string;
  isdOsd?: IsdOsd | null;
}

/** Calculates COD and rejects impossible values. Returns a warning when a supplied COD differs. */
export function computeSaleAmounts(a: SaleAmounts) {
  const cod = calculateCod({ price: a.price, dc: a.dc, advance: a.advance, discount: a.discount });
  if (cod.isNegative()) {
    throw validationError('COD cannot be negative: Advance + Discount exceed Price + DC', [
      { field: 'advance', message: 'Advance + Discount exceed Price + DC' },
    ]);
  }
  const warning =
    a.cod !== undefined && !a.cod.equals(cod)
      ? `COD recalculated as ${moneyString(cod)} (Price + DC − Advance − Discount); provided value was ${moneyString(a.cod)}`
      : null;
  return { cod, warning };
}

/** Delivery snapshot: provided values, falling back to the customer's current location. */
export function resolveDelivery(customer: Customer, d: DeliveryInput) {
  const loc = normalizeLocation(d.district ?? '', d.division ?? '');
  return {
    deliveryAddress: d.address || customer.address,
    deliveryDistrict: loc.district || customer.district,
    deliveryDivision: loc.division || customer.division,
    deliveryIsdOsd: d.isdOsd ?? customer.isdOsd,
  };
}

/** True when no other order of this customer is dated after `date`. */
export async function isLatestOrder(tx: Tx, customerRef: string, date: Date, excludeSaleId?: string): Promise<boolean> {
  const newer = await tx.sale.findFirst({
    where: { customerId: customerRef, date: { gt: date }, ...(excludeSaleId ? { NOT: { id: excludeSaleId } } : {}) },
    select: { id: true },
  });
  return !newer;
}

/**
 * Location policy for an order: the delivery address of the customer's most
 * recent order becomes their current address; older (back-dated) orders only
 * add to address history.
 */
export async function locationPolicyForOrder(
  tx: Tx,
  ids: { customerId?: string; phone?: string },
  date: Date,
  base: DetailPolicy,
): Promise<DetailPolicy> {
  const existing =
    (ids.customerId ? await findById(tx, ids.customerId) : null) ?? (ids.phone ? await findByPhone(tx, ids.phone) : null);
  if (!existing) return base;
  if (!(await isLatestOrder(tx, existing.id, date))) return 'fillBlanks';
  return base === 'fillBlanks' ? 'overwriteNonEmpty' : base;
}

export async function assertInvoiceAvailable(tx: Tx, invoice: string, exceptSaleId?: string) {
  const existing = await tx.sale.findUnique({ where: { invoice }, include: { customer: true } });
  if (existing && existing.id !== exceptSaleId) {
    throw new ConflictError(`Invoice ${invoice} already exists (customer ${existing.customer.customerId})`, { saleRef: existing.id }, 'DUPLICATE_INVOICE');
  }
}

export interface InsertSaleArgs extends SaleAmounts {
  date: Date;
  invoice: string;
  note?: string;
  agent?: string;
  delivery: DeliveryInput;
}

export async function insertSale(
  tx: Tx,
  customer: Customer,
  args: InsertSaleArgs,
  source: RecordSource,
  actor: ActorContext | null,
  opts: { invoiceChecked?: boolean } = {},
): Promise<{ sale: Sale; warning: string | null }> {
  // The unique index still guards against races when the caller already checked.
  if (!opts.invoiceChecked) await assertInvoiceAvailable(tx, args.invoice);
  const { cod, warning } = computeSaleAmounts(args);
  const delivery = resolveDelivery(customer, args.delivery);
  const sale = await tx.sale.create({
    data: {
      invoice: args.invoice,
      date: args.date,
      customerId: customer.id,
      quantity: args.quantity,
      price: args.price,
      dc: args.dc ?? 0,
      advance: args.advance ?? 0,
      discount: args.discount ?? 0,
      cod,
      note: args.note ?? '',
      agent: args.agent ?? '',
      ...delivery,
    },
  });
  if (delivery.deliveryAddress && delivery.deliveryAddress !== customer.address) {
    await recordAddress(
      tx,
      customer.id,
      { address: delivery.deliveryAddress, district: delivery.deliveryDistrict, division: delivery.deliveryDivision, isdOsd: delivery.deliveryIsdOsd },
      'SALE',
      false,
    );
  }
  await writeAudit(tx, actor, {
    action: 'CREATE',
    entity: 'Sale',
    entityId: sale.id,
    customerId: customer.id,
    summary: `Created invoice ${sale.invoice} (${formatSalesNo(sale.salesNo)}) for ${customer.customerId}${source === 'IMPORT' ? ' from bulk upload' : ''}`,
  });
  return { sale, warning };
}

export const SALE_AUDIT_FIELDS = [
  'customerId', 'date', 'invoice', 'quantity', 'price', 'dc', 'advance', 'discount', 'cod', 'note', 'agent',
  'deliveryAddress', 'deliveryDistrict', 'deliveryDivision', 'deliveryIsdOsd',
];

/**
 * Applies a partial update to a sale, recalculating COD from the merged values.
 * When the delivery location changes on the customer's latest order, the
 * customer's current address follows.
 */
export async function applySaleUpdate(
  tx: Tx,
  sale: Sale & { customer: Customer },
  input: Partial<InsertSaleArgs> & { customerRef?: string },
  actor: ActorContext | null,
  source: RecordSource = 'MANUAL',
): Promise<{ sale: Sale; warning: string | null; changes: Record<string, unknown> }> {
  if (input.invoice !== undefined && input.invoice !== sale.invoice) await assertInvoiceAvailable(tx, input.invoice, sale.id);

  let customer = sale.customer;
  if (input.customerRef && input.customerRef !== sale.customerId) {
    const target = await tx.customer.findUnique({ where: { id: input.customerRef } });
    if (!target) throw notFound('Selected customer not found');
    customer = target;
  }

  const amounts = {
    quantity: input.quantity ?? sale.quantity,
    price: input.price ?? sale.price,
    dc: input.dc ?? sale.dc,
    advance: input.advance ?? sale.advance,
    discount: input.discount ?? sale.discount,
    cod: input.cod,
  };
  const { cod, warning } = computeSaleAmounts(amounts);

  const d = input.delivery ?? {};
  const loc = normalizeLocation(d.district ?? '', d.division ?? '');
  const data: Prisma.SaleUncheckedUpdateInput = {
    ...(input.date ? { date: input.date } : {}),
    ...(input.invoice ? { invoice: input.invoice } : {}),
    ...(customer.id !== sale.customerId ? { customerId: customer.id } : {}),
    quantity: amounts.quantity,
    price: amounts.price,
    dc: amounts.dc,
    advance: amounts.advance,
    discount: amounts.discount,
    cod,
    ...(input.note !== undefined ? { note: input.note } : {}),
    ...(input.agent !== undefined ? { agent: input.agent } : {}),
    ...(d.address !== undefined ? { deliveryAddress: d.address } : {}),
    ...(d.district !== undefined ? { deliveryDistrict: loc.district } : {}),
    ...(d.division !== undefined || (d.district && loc.division) ? { deliveryDivision: loc.division } : {}),
    ...(d.isdOsd !== undefined ? { deliveryIsdOsd: d.isdOsd } : {}),
  };
  const updated = await tx.sale.update({ where: { id: sale.id }, data });

  // Issues follow their invoice when it is moved to another customer.
  if (customer.id !== sale.customerId) {
    await tx.issue.updateMany({ where: { saleId: sale.id }, data: { customerId: customer.id } });
  }

  const locationChanged = ['deliveryAddress', 'deliveryDistrict', 'deliveryDivision', 'deliveryIsdOsd'].some(
    (k) => k in data && (data as Record<string, unknown>)[k] !== (sale as Record<string, unknown>)[k],
  );
  if (locationChanged && updated.deliveryAddress) {
    const latest = await isLatestOrder(tx, customer.id, updated.date, updated.id);
    await applyCustomerDetails(
      tx,
      customer,
      {
        address: updated.deliveryAddress,
        district: updated.deliveryDistrict,
        division: updated.deliveryDivision,
        isdOsd: updated.deliveryIsdOsd,
      },
      'fillBlanks',
      latest ? 'overwriteNonEmpty' : 'fillBlanks',
      source,
    );
  }

  const changes = diffFields(sale as unknown as Record<string, unknown>, updated as unknown as Record<string, unknown>, SALE_AUDIT_FIELDS);
  if (Object.keys(changes).length) {
    await writeAudit(tx, actor, {
      action: 'UPDATE',
      entity: 'Sale',
      entityId: sale.id,
      customerId: customer.id,
      summary:
        customer.id !== sale.customerId
          ? `Moved invoice ${updated.invoice} from ${sale.customer.customerId} to ${customer.customerId}`
          : `Updated invoice ${updated.invoice}`,
      changes,
    });
  }
  return { sale: updated, warning, changes };
}

/** Deletes sales (and their linked issues) with an audit snapshot of each. */
export async function deleteSales(ids: string[], actor: ActorContext, entityLabel = 'Sale'): Promise<number> {
  return prisma.$transaction(async (tx) => {
    const sales = await tx.sale.findMany({ where: { id: { in: ids } }, include: { customer: true, issues: true } });
    if (!sales.length) throw notFound('No matching records found');
    await tx.sale.deleteMany({ where: { id: { in: sales.map((s) => s.id) } } });
    for (const s of sales) {
      await writeAudit(tx, actor, {
        action: 'DELETE',
        entity: entityLabel,
        entityId: s.id,
        customerId: s.customerId,
        summary: `Deleted invoice ${s.invoice} of ${s.customer.customerId}${s.issues.length ? ` with ${s.issues.length} linked issue(s)` : ''}`,
        changes: { snapshot: { ...saleDto(s), issues: s.issues.map((i) => ({ cr: i.cr, issue: i.issue, status: i.status })) } },
      });
    }
    return sales.length;
  });
}

/* ───────────────────────── Sales module ───────────────────────── */

const SALE_SORT: Record<string, (dir: Prisma.SortOrder) => Prisma.SaleOrderByWithRelationInput> = {
  salesId: (dir) => ({ salesNo: dir }),
  customerId: (dir) => ({ customer: { customerId: dir } }),
  customerName: (dir) => ({ customer: { name: dir } }),
  customerPhone: (dir) => ({ customer: { phone: dir } }),
  date: (dir) => ({ date: dir }),
  invoice: (dir) => ({ invoice: dir }),
  quantity: (dir) => ({ quantity: dir }),
  price: (dir) => ({ price: dir }),
  dc: (dir) => ({ dc: dir }),
  advance: (dir) => ({ advance: dir }),
  discount: (dir) => ({ discount: dir }),
  cod: (dir) => ({ cod: dir }),
  note: (dir) => ({ note: dir }),
  agent: (dir) => ({ agent: dir }),
  deliveryDistrict: (dir) => ({ deliveryDistrict: dir }),
  createdAt: (dir) => ({ createdAt: dir }),
};

export function customerSearchConditions(q: string): Prisma.CustomerWhereInput[] {
  const conditions: Prisma.CustomerWhereInput[] = [
    { customerId: { contains: q, mode: 'insensitive' } },
    { name: { contains: q, mode: 'insensitive' } },
    { aliases: { some: { alias: { contains: q, mode: 'insensitive' } } } },
  ];
  const fragment = phoneSearchFragment(q);
  if (fragment) {
    conditions.push({ phone: { contains: fragment } }, { phones: { some: { phone: { contains: fragment } } } });
  }
  return conditions;
}

export function rangeFilter(min?: number, max?: number) {
  if (min === undefined && max === undefined) return undefined;
  return { ...(min !== undefined ? { gte: min } : {}), ...(max !== undefined ? { lte: max } : {}) };
}

export function dateFilter(from?: Date, to?: Date) {
  if (!from && !to) return undefined;
  return { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) };
}

export function buildSaleWhere(q: Partial<SaleListQuery>): Prisma.SaleWhereInput {
  const and: Prisma.SaleWhereInput[] = [];
  if (q.search) {
    and.push({
      OR: [
        { invoice: { contains: q.search, mode: 'insensitive' } },
        { note: { contains: q.search, mode: 'insensitive' } },
        { agent: { contains: q.search, mode: 'insensitive' } },
        { deliveryAddress: { contains: q.search, mode: 'insensitive' } },
        { customer: { OR: customerSearchConditions(q.search) } },
      ],
    });
  }
  if (q.customerRef) and.push({ customerId: q.customerRef });
  const date = dateFilter(q.dateFrom, q.dateTo);
  if (date) and.push({ date });
  if (q.district?.length) and.push({ deliveryDistrict: { in: q.district } });
  if (q.division?.length) and.push({ deliveryDivision: { in: q.division } });
  if (q.isdOsd?.length) and.push({ deliveryIsdOsd: { in: q.isdOsd } });
  if (q.agent?.length) and.push({ agent: { in: q.agent } });
  const quantity = rangeFilter(q.minQuantity, q.maxQuantity);
  if (quantity) and.push({ quantity });
  const price = rangeFilter(q.minPrice, q.maxPrice);
  if (price) and.push({ price });
  const cod = rangeFilter(q.minCod, q.maxCod);
  if (cod) and.push({ cod });
  return and.length ? { AND: and } : {};
}

export function saleOrderBy(sortBy?: string, sortDir: Prisma.SortOrder = 'desc'): Prisma.SaleOrderByWithRelationInput[] {
  const primary = sortBy && SALE_SORT[sortBy] ? SALE_SORT[sortBy](sortDir) : { date: sortDir };
  return [primary, { salesNo: 'desc' }];
}

const saleInclude = { customer: true, _count: { select: { issues: true } } } satisfies Prisma.SaleInclude;

export async function listSales(q: SaleListQuery): Promise<Paginated<ReturnType<typeof saleDto>>> {
  const where = buildSaleWhere(q);
  const [total, rows] = await Promise.all([
    prisma.sale.count({ where }),
    prisma.sale.findMany({
      where,
      include: saleInclude,
      orderBy: saleOrderBy(q.sortBy, q.sortDir),
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
    }),
  ]);
  return { data: rows.map(saleDto), meta: buildMeta(q.page, q.pageSize, total) };
}

export async function salesSummary(q: Partial<SaleListQuery>) {
  const where = buildSaleWhere(q);
  const [agg, customers] = await Promise.all([
    prisma.sale.aggregate({
      where,
      _count: { _all: true },
      _sum: { quantity: true, price: true, dc: true, advance: true, discount: true, cod: true },
      _avg: { price: true },
    }),
    prisma.customer.count({ where: { sales: { some: where } } }),
  ]);
  return {
    orders: agg._count._all,
    customers,
    quantity: agg._sum.quantity ?? 0,
    totalPrice: moneyString(agg._sum.price),
    totalDc: moneyString(agg._sum.dc),
    totalAdvance: moneyString(agg._sum.advance),
    totalDiscount: moneyString(agg._sum.discount),
    totalCod: moneyString(agg._sum.cod),
    averageOrderValue: moneyString(agg._avg.price),
  };
}

export async function getSale(id: string) {
  const sale = await prisma.sale.findUnique({
    where: { id },
    include: {
      ...saleInclude,
      issues: { include: { assignedTo: { select: { id: true, name: true } } }, orderBy: { createdAt: 'asc' } },
    },
  });
  if (!sale) throw notFound('Sale not found');
  return {
    ...saleDto(sale),
    issues: sale.issues.map((i) => ({
      id: i.id,
      date: formatDate(i.date),
      cr: i.cr,
      issue: i.issue,
      status: i.status,
      priority: i.priority,
      resolution: i.resolution,
    })),
  };
}

export async function createSale(input: SaleCreateInput, actor: ActorContext) {
  return prisma.$transaction(async (tx) => {
    let customer: Customer;
    if (input.newCustomer) {
      if (!hasPermission(actor.permissions, 'customers.create')) throw forbidden('You do not have permission to create customers');
      customer = await createCustomer(tx, input.newCustomer, 'MANUAL', actor);
    } else {
      const found = await tx.customer.findUnique({ where: { id: input.customerRef! } });
      if (!found) throw new AppError(404, 'Selected customer not found', 'CUSTOMER_NOT_FOUND');
      customer = found;
    }
    const { sale, warning } = await insertSale(
      tx,
      customer,
      {
        ...input,
        delivery: {
          address: input.deliveryAddress,
          district: input.deliveryDistrict,
          division: input.deliveryDivision,
          isdOsd: input.deliveryIsdOsd,
        },
      },
      'MANUAL',
      actor,
    );
    // A new delivery address on the customer's latest order becomes their current address.
    if (!input.newCustomer && input.deliveryAddress && (await isLatestOrder(tx, customer.id, sale.date, sale.id))) {
      await applyCustomerDetails(
        tx,
        customer,
        { address: input.deliveryAddress, district: input.deliveryDistrict, division: input.deliveryDivision, isdOsd: input.deliveryIsdOsd },
        'fillBlanks',
        'overwriteNonEmpty',
        'SALE',
      );
    }
    const full = await tx.sale.findUniqueOrThrow({ where: { id: sale.id }, include: saleInclude });
    return { sale: saleDto(full), warning };
  });
}

export async function updateSale(id: string, input: SaleUpdateInput, actor: ActorContext) {
  return prisma.$transaction(async (tx) => {
    const sale = await tx.sale.findUnique({ where: { id }, include: { customer: true } });
    if (!sale) throw notFound('Sale not found');
    const { warning } = await applySaleUpdate(
      tx,
      sale,
      {
        ...input,
        delivery: {
          address: input.deliveryAddress,
          district: input.deliveryDistrict,
          division: input.deliveryDivision,
          isdOsd: input.deliveryIsdOsd,
        },
      },
      actor,
    );
    const full = await tx.sale.findUniqueOrThrow({ where: { id }, include: saleInclude });
    return { sale: saleDto(full), warning };
  });
}
