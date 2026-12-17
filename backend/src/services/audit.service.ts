import { AsyncLocalStorage } from 'node:async_hooks';
import { Prisma } from '@prisma/client';
import { prisma, type Db } from '../config/prisma';
import type { ActorContext, Paginated } from '../types';
import type { AuditListQuery } from '../validators/list.validator';
import { buildMeta } from '../utils/pagination';
import { addDays } from '../utils/date';

export interface AuditEntry {
  action: string;
  entity: string;
  entityId?: string | null;
  customerId?: string | null;
  summary: string;
  changes?: Record<string, unknown> | null;
}

export type FieldChanges = Record<string, { from: unknown; to: unknown }>;

function serialize(value: unknown): unknown {
  if (value instanceof Prisma.Decimal) return value.toFixed(2);
  if (value instanceof Date) return value.toISOString();
  return value ?? null;
}

/** Field-level differences between two records, limited to the given keys. */
export function diffFields(before: Record<string, unknown>, after: Record<string, unknown>, keys: string[]): FieldChanges {
  const changes: FieldChanges = {};
  for (const key of keys) {
    if (!(key in after)) continue;
    const from = serialize(before[key]);
    const to = serialize(after[key]);
    if (JSON.stringify(from) !== JSON.stringify(to)) changes[key] = { from, to };
  }
  return changes;
}

/**
 * Inside `bufferAudits`, audit entries are collected instead of inserted, so
 * bulk imports can write them in batches after each row commits.
 */
const auditBuffer = new AsyncLocalStorage<Prisma.AuditLogCreateManyInput[]>();

export async function bufferAudits<T>(fn: () => Promise<T>): Promise<{ result: T; entries: Prisma.AuditLogCreateManyInput[] }> {
  const entries: Prisma.AuditLogCreateManyInput[] = [];
  const result = await auditBuffer.run(entries, fn);
  return { result, entries };
}

export async function writeAudit(db: Db, actor: ActorContext | null, entry: AuditEntry): Promise<void> {
  const data: Prisma.AuditLogCreateManyInput = {
    userId: actor?.userId ?? null,
    ip: actor?.ip ?? '',
    userAgent: (actor?.userAgent ?? '').slice(0, 300),
    action: entry.action,
    entity: entry.entity,
    entityId: entry.entityId ?? null,
    customerId: entry.customerId ?? null,
    summary: entry.summary.slice(0, 500),
    changes: entry.changes ? (entry.changes as Prisma.InputJsonValue) : Prisma.JsonNull,
  };
  const buffer = auditBuffer.getStore();
  if (buffer) {
    buffer.push({ ...data, createdAt: new Date() });
    return;
  }
  await db.auditLog.create({ data });
}

export async function listAuditLogs(query: AuditListQuery): Promise<Paginated<unknown>> {
  const where: Prisma.AuditLogWhereInput = {
    ...(query.userId ? { userId: query.userId } : {}),
    ...(query.entity ? { entity: query.entity } : {}),
    ...(query.action ? { action: query.action } : {}),
    ...(query.customerRef ? { customerId: query.customerRef } : {}),
    ...(query.dateFrom || query.dateTo
      ? {
          createdAt: {
            ...(query.dateFrom ? { gte: query.dateFrom } : {}),
            ...(query.dateTo ? { lt: addDays(query.dateTo, 1) } : {}),
          },
        }
      : {}),
    ...(query.search
      ? {
          OR: [
            { summary: { contains: query.search, mode: 'insensitive' } },
            { entityId: { contains: query.search, mode: 'insensitive' } },
            { user: { name: { contains: query.search, mode: 'insensitive' } } },
          ],
        }
      : {}),
  };
  const [total, rows] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({
      where,
      include: { user: { select: { id: true, name: true, email: true } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
  ]);
  return { data: rows, meta: buildMeta(query.page, query.pageSize, total) };
}

export async function auditFilterOptions() {
  const [entities, actions] = await Promise.all([
    prisma.auditLog.findMany({ distinct: ['entity'], select: { entity: true }, orderBy: { entity: 'asc' } }),
    prisma.auditLog.findMany({ distinct: ['action'], select: { action: true }, orderBy: { action: 'asc' } }),
  ]);
  return { entities: entities.map((e) => e.entity), actions: actions.map((a) => a.action) };
}
