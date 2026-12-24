import type { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import type { ActorContext, Paginated } from '../types';
import type { MainRowInput, MainUpdateInput } from '../validators/record.validator';
import type { MainListQuery } from '../validators/list.validator';
import { notFound, validationError } from '../utils/http-error';
import { buildMeta } from '../utils/pagination';
import { mainInclude, mainRowDto, type MainRowDto } from '../utils/serializers';
import { diffFields, writeAudit } from './audit.service';
import { resolveCustomer, setPrimaryPhone } from './customer-identity.service';
import {
  applySaleUpdate,
  customerSearchConditions,
  dateFilter,
  insertSale,
  locationPolicyForOrder,
  rangeFilter,
} from './sale.service';
import { insertIssue } from './issue.service';

/* ───────────────────────── Query building ───────────────────────── */

const MAIN_SORT: Record<string, (dir: Prisma.SortOrder) => Prisma.SaleOrderByWithRelationInput> = {
  customerId: (dir) => ({ customer: { customerId: dir } }),
  date: (dir) => ({ date: dir }),
  invoice: (dir) => ({ invoice: dir }),
  name: (dir) => ({ customer: { name: dir } }),
  address: (dir) => ({ deliveryAddress: dir }),
  phone: (dir) => ({ customer: { phone: dir } }),
  quantity: (dir) => ({ quantity: dir }),
  price: (dir) => ({ price: dir }),
  dc: (dir) => ({ dc: dir }),
  advance: (dir) => ({ advance: dir }),
  cod: (dir) => ({ cod: dir }),
  ld: (dir) => ({ customer: { ld: dir } }),
  riskCheck: (dir) => ({ customer: { riskCheck: dir } }),
  isdOsd: (dir) => ({ deliveryIsdOsd: dir }),
  district: (dir) => ({ deliveryDistrict: dir }),
  division: (dir) => ({ deliveryDivision: dir }),
  note: (dir) => ({ note: dir }),
  agent: (dir) => ({ agent: dir }),
  discount: (dir) => ({ discount: dir }),
  issueCount: (dir) => ({ issues: { _count: dir } }),
  createdAt: (dir) => ({ createdAt: dir }),
  updatedAt: (dir) => ({ updatedAt: dir }),
};

export const MAIN_SORTABLE = Object.keys(MAIN_SORT);

export function buildMainWhere(q: Partial<MainListQuery>): Prisma.SaleWhereInput {
  const and: Prisma.SaleWhereInput[] = [];
  if (q.search) {
    const s = q.search;
    and.push({
      OR: [
        { invoice: { contains: s, mode: 'insensitive' } },
        { deliveryAddress: { contains: s, mode: 'insensitive' } },
        { deliveryDistrict: { contains: s, mode: 'insensitive' } },
        { deliveryDivision: { contains: s, mode: 'insensitive' } },
        { note: { contains: s, mode: 'insensitive' } },
        { agent: { contains: s, mode: 'insensitive' } },
        { customer: { OR: [...customerSearchConditions(s), { ld: { contains: s, mode: 'insensitive' } }, { riskCheck: { contains: s, mode: 'insensitive' } }] } },
        { issues: { some: { OR: [{ issue: { contains: s, mode: 'insensitive' } }, { cr: { contains: s, mode: 'insensitive' } }] } } },
      ],
    });
  }
  const date = dateFilter(q.dateFrom, q.dateTo);
  if (date) and.push({ date });
  if (q.district?.length) and.push({ deliveryDistrict: { in: q.district } });
  if (q.division?.length) and.push({ deliveryDivision: { in: q.division } });
  if (q.isdOsd?.length) and.push({ deliveryIsdOsd: { in: q.isdOsd } });
  if (q.agent?.length) and.push({ agent: { in: q.agent } });
  if (q.riskCheck?.length) and.push({ customer: { riskCheck: { in: q.riskCheck } } });
  if (q.hasIssue === 'yes') and.push({ issues: { some: {} } });
  if (q.hasIssue === 'no') and.push({ issues: { none: {} } });
  if (q.issueStatus?.length) and.push({ issues: { some: { status: { in: q.issueStatus } } } });
  const price = rangeFilter(q.minPrice, q.maxPrice);
  if (price) and.push({ price });
  const cod = rangeFilter(q.minCod, q.maxCod);
  if (cod) and.push({ cod });
  const quantity = rangeFilter(q.minQuantity, q.maxQuantity);
  if (quantity) and.push({ quantity });
  return and.length ? { AND: and } : {};
}

export function mainOrderBy(sortBy?: string, sortDir: Prisma.SortOrder = 'desc'): Prisma.SaleOrderByWithRelationInput[] {
  const primary = sortBy && MAIN_SORT[sortBy] ? MAIN_SORT[sortBy](sortDir) : { date: sortDir };
  return [primary, { salesNo: sortDir }];
}

export async function listMain(q: MainListQuery): Promise<Paginated<MainRowDto>> {
  const where = buildMainWhere(q);
  const [total, rows] = await Promise.all([
    prisma.sale.count({ where }),
    prisma.sale.findMany({
      where,
      include: mainInclude,
      orderBy: mainOrderBy(q.sortBy, q.sortDir),
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
    }),
  ]);
  return { data: rows.map(mainRowDto), meta: buildMeta(q.page, q.pageSize, total) };
}

export async function getMain(id: string): Promise<MainRowDto> {
  const sale = await prisma.sale.findUnique({ where: { id }, include: mainInclude });
  if (!sale) throw notFound('Record not found');
  return mainRowDto(sale);
}

/* ───────────────────────── Mutations ───────────────────────── */

/**
 * Creates one Main Data record: resolves (or creates) the customer, stores the
 * invoice as a sale, and logs an issue when Issue/CR is provided — all in one
 * transaction.
 */
export async function createMain(input: MainRowInput, actor: ActorContext) {
  return prisma.$transaction(async (tx) => {
    const locationPolicy = await locationPolicyForOrder(tx, input, input.date, 'overwriteNonEmpty');
    const resolved = await resolveCustomer(tx, input, {
      allowCreate: true,
      policy: 'overwriteNonEmpty',
      locationPolicy,
      source: 'MANUAL',
      actor,
    });
    const { sale, warning } = await insertSale(
      tx,
      resolved.customer,
      { ...input, delivery: { address: input.address, district: input.district, division: input.division, isdOsd: input.isdOsd } },
      'MANUAL',
      actor,
    );
    if (input.issue || input.cr) {
      await insertIssue(tx, resolved.customer, sale, { date: input.date, cr: input.cr, issue: input.issue }, 'MANUAL', actor);
    }
    const row = await tx.sale.findUniqueOrThrow({ where: { id: sale.id }, include: mainInclude });
    const warnings = [...resolved.warnings, ...(warning ? [warning] : [])];
    return { record: mainRowDto(row), customerCreated: resolved.created, warnings };
  });
}

/**
 * Partial update from the edit form or an inline cell edit. Customer fields
 * (name, phone, LD, Risk Check) update the shared customer profile; order
 * fields update the sale; Issue/CR update the record's primary issue.
 */
export async function updateMain(id: string, input: MainUpdateInput, actor: ActorContext) {
  return prisma.$transaction(async (tx) => {
    const sale = await tx.sale.findUnique({
      where: { id },
      include: { customer: true, issues: { orderBy: [{ createdAt: 'asc' }, { issueNo: 'asc' }], take: 1 } },
    });
    if (!sale) throw notFound('Record not found');
    const warnings: string[] = [];

    // Customer profile fields.
    let customer = sale.customer;
    if (input.phone && input.phone !== customer.phone) {
      await setPrimaryPhone(tx, customer, input.phone, 'MANUAL');
      customer = { ...customer, phone: input.phone };
    }
    const customerData: Prisma.CustomerUpdateInput = {};
    if (input.name !== undefined && input.name !== customer.name) customerData.name = input.name;
    if (input.ld !== undefined && input.ld !== customer.ld) customerData.ld = input.ld;
    if (input.riskCheck !== undefined && input.riskCheck !== customer.riskCheck) customerData.riskCheck = input.riskCheck;
    if (Object.keys(customerData).length || customer.phone !== sale.customer.phone) {
      const updatedCustomer = Object.keys(customerData).length
        ? await tx.customer.update({ where: { id: customer.id }, data: customerData })
        : customer;
      await writeAudit(tx, actor, {
        action: 'UPDATE',
        entity: 'Customer',
        entityId: customer.id,
        customerId: customer.id,
        summary: `Updated customer ${customer.customerId} from Main Data (invoice ${sale.invoice})`,
        changes: diffFields(sale.customer as unknown as Record<string, unknown>, updatedCustomer as unknown as Record<string, unknown>, ['name', 'phone', 'ld', 'riskCheck']),
      });
      customer = updatedCustomer;
    }

    // Order fields.
    const saleKeys = ['date', 'invoice', 'quantity', 'price', 'dc', 'advance', 'discount', 'cod', 'note', 'agent', 'address', 'district', 'division', 'isdOsd'] as const;
    if (saleKeys.some((k) => input[k] !== undefined)) {
      const { warning } = await applySaleUpdate(
        tx,
        { ...sale, customer },
        {
          date: input.date,
          invoice: input.invoice,
          quantity: input.quantity,
          price: input.price,
          dc: input.dc,
          advance: input.advance,
          discount: input.discount,
          cod: input.cod,
          note: input.note,
          agent: input.agent,
          delivery: { address: input.address, district: input.district, division: input.division, isdOsd: input.isdOsd },
        },
        actor,
      );
      if (warning) warnings.push(warning);
    }

    // Primary issue fields.
    if (input.issue !== undefined || input.cr !== undefined) {
      const primary = sale.issues[0];
      if (primary) {
        const next = { issue: input.issue ?? primary.issue, cr: input.cr ?? primary.cr };
        if (!next.issue && !next.cr) {
          throw validationError('Issue and CR cannot both be empty. Delete the issue from Issue Management instead.', [
            { field: 'issue', message: 'Issue cannot be empty while it exists' },
          ]);
        }
        if (next.issue !== primary.issue || next.cr !== primary.cr) {
          await tx.issue.update({ where: { id: primary.id }, data: next });
          await writeAudit(tx, actor, {
            action: 'UPDATE',
            entity: 'Issue',
            entityId: primary.id,
            customerId: customer.id,
            summary: `Updated issue on invoice ${sale.invoice} from Main Data`,
            changes: diffFields(primary as unknown as Record<string, unknown>, next, ['issue', 'cr']),
          });
        }
      } else if (input.issue || input.cr) {
        await insertIssue(tx, customer, sale, { date: input.date ?? sale.date, issue: input.issue ?? '', cr: input.cr ?? '' }, 'MANUAL', actor);
      }
    }

    const row = await tx.sale.findUniqueOrThrow({ where: { id }, include: mainInclude });
    return { record: mainRowDto(row), warnings };
  });
}
