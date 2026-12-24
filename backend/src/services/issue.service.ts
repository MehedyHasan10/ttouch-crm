import { Prisma, type Customer, type IssuePriority, type IssueStatus, type RecordSource, type Sale } from '@prisma/client';
import { prisma, type Tx } from '../config/prisma';
import type { ActorContext, Paginated } from '../types';
import type { IssueCreateInput, IssueUpdateInput } from '../validators/record.validator';
import type { IssueListQuery } from '../validators/list.validator';
import { AppError, ConflictError, notFound, validationError } from '../utils/http-error';
import { buildMeta } from '../utils/pagination';
import { formatIssueNo, issueDto } from '../utils/serializers';
import { normalizeKey } from '../utils/strings';
import { diffFields, writeAudit } from './audit.service';
import { customerSearchConditions, dateFilter } from './sale.service';

const issueInclude = {
  customer: true,
  sale: true,
  assignedTo: { select: { id: true, name: true } },
} satisfies Prisma.IssueInclude;

const isClosed = (s: IssueStatus) => s === 'RESOLVED' || s === 'CLOSED';

export interface InsertIssueArgs {
  date: Date;
  cr?: string;
  issue: string;
  status?: IssueStatus;
  priority?: IssuePriority;
  resolution?: string;
  note?: string;
  assignedToId?: string | null;
}

/**
 * Finds an existing issue with the same description and CR on the same invoice
 * (or, for issues without an invoice, the same customer). Used to keep repeated
 * imports idempotent.
 */
export async function findDuplicateIssue(tx: Tx, customerRef: string, saleRef: string | null, issue: string, cr: string) {
  const candidates = await tx.issue.findMany({
    where: { customerId: customerRef, saleId: saleRef, cr: { equals: cr, mode: 'insensitive' } },
    select: { id: true, issue: true },
  });
  const key = normalizeKey(issue);
  return candidates.find((c) => normalizeKey(c.issue) === key) ?? null;
}

async function assertAssignee(tx: Tx, userId: string | null | undefined) {
  if (!userId) return;
  const user = await tx.user.findUnique({ where: { id: userId }, select: { isActive: true } });
  if (!user || !user.isActive) throw validationError('Assigned user not found or inactive', [{ field: 'assignedToId', message: 'Select an active user' }]);
}

export async function insertIssue(
  tx: Tx,
  customer: Customer,
  sale: Sale | null,
  args: InsertIssueArgs,
  source: RecordSource,
  actor: ActorContext | null,
) {
  if (!args.issue && !args.cr) throw validationError('Issue description or CR is required');
  await assertAssignee(tx, args.assignedToId);
  const status = args.status ?? 'OPEN';
  const created = await tx.issue.create({
    data: {
      customerId: customer.id,
      saleId: sale?.id ?? null,
      date: args.date,
      cr: args.cr ?? '',
      issue: args.issue,
      status,
      priority: args.priority ?? 'MEDIUM',
      resolution: args.resolution ?? '',
      note: args.note ?? '',
      assignedToId: args.assignedToId ?? null,
      resolvedAt: isClosed(status) ? new Date() : null,
    },
  });
  await writeAudit(tx, actor, {
    action: 'CREATE',
    entity: 'Issue',
    entityId: created.id,
    customerId: customer.id,
    summary: `Logged issue ${formatIssueNo(created.issueNo)} for ${customer.customerId}${sale ? ` on invoice ${sale.invoice}` : ''}${source === 'IMPORT' ? ' from bulk upload' : ''}`,
  });
  return created;
}

/* ───────────────────────── Listing ───────────────────────── */

const ISSUE_SORT: Record<string, (dir: Prisma.SortOrder) => Prisma.IssueOrderByWithRelationInput> = {
  issueId: (dir) => ({ issueNo: dir }),
  customerId: (dir) => ({ customer: { customerId: dir } }),
  customerName: (dir) => ({ customer: { name: dir } }),
  invoice: (dir) => ({ sale: { invoice: dir } }),
  date: (dir) => ({ date: dir }),
  cr: (dir) => ({ cr: dir }),
  status: (dir) => ({ status: dir }),
  priority: (dir) => ({ priority: dir }),
  createdAt: (dir) => ({ createdAt: dir }),
  updatedAt: (dir) => ({ updatedAt: dir }),
};

export function buildIssueWhere(q: Partial<IssueListQuery>, currentUserId?: string): Prisma.IssueWhereInput {
  const and: Prisma.IssueWhereInput[] = [];
  if (q.search) {
    const issueNo = Number(q.search.replace(/^ISU-?/i, ''));
    and.push({
      OR: [
        { issue: { contains: q.search, mode: 'insensitive' } },
        { cr: { contains: q.search, mode: 'insensitive' } },
        { resolution: { contains: q.search, mode: 'insensitive' } },
        { sale: { invoice: { contains: q.search, mode: 'insensitive' } } },
        { customer: { OR: customerSearchConditions(q.search) } },
        ...(Number.isInteger(issueNo) && issueNo > 0 && issueNo < 2 ** 31 ? [{ issueNo }] : []),
      ],
    });
  }
  if (q.customerRef) and.push({ customerId: q.customerRef });
  if (q.saleRef) and.push({ saleId: q.saleRef });
  const date = dateFilter(q.dateFrom, q.dateTo);
  if (date) and.push({ date });
  if (q.status?.length) and.push({ status: { in: q.status as IssueStatus[] } });
  if (q.priority?.length) and.push({ priority: { in: q.priority as IssuePriority[] } });
  if (q.agent?.length) and.push({ sale: { agent: { in: q.agent } } });
  if (q.hasInvoice === 'yes') and.push({ saleId: { not: null } });
  if (q.hasInvoice === 'no') and.push({ saleId: null });
  if (q.assignedTo === 'unassigned') and.push({ assignedToId: null });
  else if (q.assignedTo === 'me' && currentUserId) and.push({ assignedToId: currentUserId });
  else if (q.assignedTo) and.push({ assignedToId: q.assignedTo });
  return and.length ? { AND: and } : {};
}

export function issueOrderBy(sortBy?: string, sortDir: Prisma.SortOrder = 'desc'): Prisma.IssueOrderByWithRelationInput[] {
  const primary = sortBy && ISSUE_SORT[sortBy] ? ISSUE_SORT[sortBy](sortDir) : { date: sortDir };
  return [primary, { issueNo: 'desc' }];
}

export async function listIssues(q: IssueListQuery, currentUserId: string): Promise<Paginated<ReturnType<typeof issueDto>>> {
  const where = buildIssueWhere(q, currentUserId);
  const [total, rows] = await Promise.all([
    prisma.issue.count({ where }),
    prisma.issue.findMany({
      where,
      include: issueInclude,
      orderBy: issueOrderBy(q.sortBy, q.sortDir),
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
    }),
  ]);
  return { data: rows.map(issueDto), meta: buildMeta(q.page, q.pageSize, total) };
}

export async function issuesSummary(q: Partial<IssueListQuery>, currentUserId: string) {
  const where = buildIssueWhere({ ...q, status: [] }, currentUserId);
  const [byStatus, byPriority] = await Promise.all([
    prisma.issue.groupBy({ by: ['status'], where, _count: { _all: true } }),
    prisma.issue.groupBy({ by: ['priority'], where, _count: { _all: true } }),
  ]);
  const status = Object.fromEntries(['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'].map((s) => [s, 0])) as Record<IssueStatus, number>;
  for (const row of byStatus) status[row.status] = row._count._all;
  const priority = Object.fromEntries(['LOW', 'MEDIUM', 'HIGH', 'URGENT'].map((p) => [p, 0])) as Record<IssuePriority, number>;
  for (const row of byPriority) priority[row.priority] = row._count._all;
  const total = Object.values(status).reduce((a, b) => a + b, 0);
  return { total, open: status.OPEN + status.IN_PROGRESS, byStatus: status, byPriority: priority };
}

export async function getIssue(id: string) {
  const issue = await prisma.issue.findUnique({ where: { id }, include: issueInclude });
  if (!issue) throw notFound('Issue not found');
  return issueDto(issue);
}

/* ───────────────────────── Mutations ───────────────────────── */

async function resolveIssueTarget(tx: Tx, customerRef: string | undefined, invoice: string | undefined) {
  let sale: (Sale & { customer: Customer }) | null = null;
  if (invoice) {
    sale = await tx.sale.findUnique({ where: { invoice }, include: { customer: true } });
    if (!sale) throw new AppError(404, `Invoice ${invoice} not found`, 'SALE_NOT_FOUND');
  }
  let customer: Customer | null = sale?.customer ?? null;
  if (customerRef) {
    const found = await tx.customer.findUnique({ where: { id: customerRef } });
    if (!found) throw new AppError(404, 'Selected customer not found', 'CUSTOMER_NOT_FOUND');
    if (sale && sale.customerId !== found.id) {
      throw new ConflictError(`Invoice ${sale.invoice} belongs to ${sale.customer.customerId}, not ${found.customerId}`);
    }
    customer = found;
  }
  if (!customer) throw validationError('Select a customer or an invoice');
  return { customer, sale };
}

export async function createIssue(input: IssueCreateInput, actor: ActorContext) {
  return prisma.$transaction(async (tx) => {
    const { customer, sale } = await resolveIssueTarget(tx, input.customerRef, input.invoice);
    const created = await insertIssue(tx, customer, sale, input, 'MANUAL', actor);
    return issueDto(await tx.issue.findUniqueOrThrow({ where: { id: created.id }, include: issueInclude }));
  });
}

const ISSUE_AUDIT_FIELDS = ['customerId', 'saleId', 'date', 'cr', 'issue', 'status', 'priority', 'resolution', 'note', 'assignedToId'];

export async function updateIssue(id: string, input: IssueUpdateInput, actor: ActorContext) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.issue.findUnique({ where: { id }, include: { customer: true, sale: true } });
    if (!existing) throw notFound('Issue not found');

    const data: Prisma.IssueUncheckedUpdateInput = {};
    if (input.customerRef !== undefined || input.invoice !== undefined) {
      const invoice = input.invoice !== undefined ? input.invoice || undefined : existing.sale?.invoice;
      const customerRef = input.customerRef ?? (input.invoice !== undefined && input.invoice ? undefined : existing.customerId);
      const target = await resolveIssueTarget(tx, customerRef, invoice);
      data.customerId = target.customer.id;
      data.saleId = target.sale?.id ?? null;
    }
    if (input.date) data.date = input.date;
    if (input.cr !== undefined) data.cr = input.cr;
    if (input.issue !== undefined) data.issue = input.issue;
    if (input.priority) data.priority = input.priority;
    if (input.resolution !== undefined) data.resolution = input.resolution;
    if (input.note !== undefined) data.note = input.note;
    if (input.assignedToId !== undefined) {
      await assertAssignee(tx, input.assignedToId);
      data.assignedToId = input.assignedToId;
    }
    if (input.status && input.status !== existing.status) {
      data.status = input.status;
      data.resolvedAt = isClosed(input.status) ? new Date() : null;
    }
    const updated = await tx.issue.update({ where: { id }, data, include: issueInclude });
    const changes = diffFields(existing as unknown as Record<string, unknown>, updated as unknown as Record<string, unknown>, ISSUE_AUDIT_FIELDS);
    if (Object.keys(changes).length) {
      await writeAudit(tx, actor, {
        action: changes.status ? 'STATUS_CHANGE' : 'UPDATE',
        entity: 'Issue',
        entityId: id,
        customerId: updated.customerId,
        summary: changes.status
          ? `Issue ${formatIssueNo(updated.issueNo)} status ${existing.status} → ${updated.status}`
          : `Updated issue ${formatIssueNo(updated.issueNo)}`,
        changes,
      });
    }
    return issueDto(updated);
  });
}

export async function deleteIssues(ids: string[], actor: ActorContext): Promise<number> {
  return prisma.$transaction(async (tx) => {
    const issues = await tx.issue.findMany({ where: { id: { in: ids } }, include: { customer: true, sale: true } });
    if (!issues.length) throw notFound('No matching issues found');
    await tx.issue.deleteMany({ where: { id: { in: issues.map((i) => i.id) } } });
    for (const i of issues) {
      await writeAudit(tx, actor, {
        action: 'DELETE',
        entity: 'Issue',
        entityId: i.id,
        customerId: i.customerId,
        summary: `Deleted issue ${formatIssueNo(i.issueNo)} of ${i.customer.customerId}`,
        changes: { snapshot: issueDto(i) },
      });
    }
    return issues.length;
  });
}
