import { Prisma, type Customer } from '@prisma/client';
import { prisma, type Db } from '../config/prisma';
import type { ActorContext } from '../types';
import type { z } from 'zod';
import type { mergeSchema } from '../validators/record.validator';
import { badRequest, notFound } from '../utils/http-error';
import { customerDto } from '../utils/serializers';
import { normalizeLocation } from '../utils/bd-geo';
import { writeAudit } from './audit.service';
import { recordAddress } from './customer-identity.service';

const MERGE_FIELDS = ['name', 'address', 'ld', 'riskCheck', 'isdOsd', 'district', 'division'] as const;
type MergeField = (typeof MERGE_FIELDS)[number];

async function loadParticipants(db: Db, survivorId: string, mergeIds: string[]) {
  const ids = [...new Set(mergeIds)];
  if (ids.includes(survivorId)) throw badRequest('The surviving customer cannot also be merged into itself');
  const customers = await db.customer.findMany({
    where: { id: { in: [survivorId, ...ids] } },
    include: { _count: { select: { sales: true, issues: true, phones: true, addresses: true } }, phones: true },
  });
  const survivor = customers.find((c) => c.id === survivorId);
  if (!survivor) throw notFound('Surviving customer not found');
  const merged = ids.map((id) => customers.find((c) => c.id === id));
  if (merged.some((m) => !m)) throw notFound('One or more customers to merge were not found');
  return { survivor, merged: merged as NonNullable<(typeof merged)[number]>[] };
}

/** Survivor values, with blank fields filled from the merged customers. */
function suggestedValues(survivor: Customer, merged: Customer[]): Record<MergeField, string | null> {
  const result = {} as Record<MergeField, string | null>;
  for (const field of MERGE_FIELDS) {
    const own = survivor[field];
    result[field] = own || merged.map((m) => m[field]).find((v) => v) || (field === 'isdOsd' ? null : '');
  }
  return result;
}

export async function previewMerge(survivorId: string, mergeIds: string[]) {
  const { survivor, merged } = await loadParticipants(prisma, survivorId, mergeIds);
  const all = [survivor, ...merged];
  const fieldOptions = Object.fromEntries(
    MERGE_FIELDS.map((field) => [field, [...new Set(all.map((c) => c[field]).filter((v): v is NonNullable<typeof v> => Boolean(v)))]]),
  );
  return {
    survivor: { ...customerDto(survivor), counts: survivor._count },
    merged: merged.map((m) => ({ ...customerDto(m), counts: m._count })),
    moving: {
      sales: merged.reduce((n, m) => n + m._count.sales, 0),
      issues: merged.reduce((n, m) => n + m._count.issues, 0),
      phones: merged.flatMap((m) => m.phones.map((p) => p.phone)),
      addresses: merged.reduce((n, m) => n + m._count.addresses, 0),
      customerIdsRetired: merged.map((m) => m.customerId),
    },
    fieldOptions,
    result: suggestedValues(survivor, merged),
  };
}

export async function executeMerge(input: z.infer<typeof mergeSchema>, actor: ActorContext) {
  return prisma.$transaction(
    async (tx) => {
      const { survivor, merged } = await loadParticipants(tx, input.survivorId, input.mergeIds);
      const mergedIds = merged.map((m) => m.id);

      const movedSales = await tx.sale.updateMany({ where: { customerId: { in: mergedIds } }, data: { customerId: survivor.id } });
      const movedIssues = await tx.issue.updateMany({ where: { customerId: { in: mergedIds } }, data: { customerId: survivor.id } });
      await tx.customerPhone.updateMany({ where: { customerId: { in: mergedIds } }, data: { customerId: survivor.id, isPrimary: false } });

      const survivorKeys = new Set(
        (await tx.customerAddress.findMany({ where: { customerId: survivor.id }, select: { addressKey: true } })).map((a) => a.addressKey),
      );
      const mergedAddresses = await tx.customerAddress.findMany({ where: { customerId: { in: mergedIds } } });
      for (const a of mergedAddresses) {
        if (survivorKeys.has(a.addressKey)) {
          await tx.customerAddress.delete({ where: { id: a.id } });
        } else {
          await tx.customerAddress.update({ where: { id: a.id }, data: { customerId: survivor.id, isCurrent: false, source: 'MERGE' } });
          survivorKeys.add(a.addressKey);
        }
      }

      await tx.customerIdAlias.updateMany({ where: { customerId: { in: mergedIds } }, data: { customerId: survivor.id } });
      await tx.riskCheck.updateMany({ where: { customerId: { in: mergedIds } }, data: { customerId: survivor.id } });
      // Retired Customer IDs keep resolving to the survivor (imports, lookups, search).
      for (const m of merged) await tx.customerIdAlias.create({ data: { alias: m.customerId, customerId: survivor.id } });

      // Keep the activity timeline continuous.
      await tx.auditLog.updateMany({ where: { customerId: { in: mergedIds } }, data: { customerId: survivor.id } });

      const values = { ...suggestedValues(survivor, merged), ...(input.fields ?? {}) };
      const loc = normalizeLocation(values.district ?? '', values.division ?? '');
      const data: Prisma.CustomerUpdateInput = {
        name: values.name || survivor.name,
        address: values.address ?? '',
        ld: values.ld ?? '',
        riskCheck: values.riskCheck ?? '',
        isdOsd: (values.isdOsd as Customer['isdOsd']) ?? null,
        district: loc.district,
        division: loc.division,
      };

      await tx.customer.deleteMany({ where: { id: { in: mergedIds } } });
      const updated = await tx.customer.update({ where: { id: survivor.id }, data });
      if (updated.address && updated.address !== survivor.address) {
        await recordAddress(tx, survivor.id, { address: updated.address, district: updated.district, division: updated.division, isdOsd: updated.isdOsd }, 'MERGE', true);
      }

      const snapshot = merged.map((m) => ({ ...customerDto(m), phones: m.phones.map((p) => p.phone), counts: m._count }));
      const record = await tx.customerMerge.create({
        data: {
          survivorId: survivor.id,
          survivorCustomerId: survivor.customerId,
          mergedCustomerIds: merged.map((m) => m.customerId),
          mergedSnapshot: snapshot as unknown as Prisma.InputJsonValue,
          movedSales: movedSales.count,
          movedIssues: movedIssues.count,
          reason: input.reason,
          userId: actor.userId,
        },
      });
      await writeAudit(tx, actor, {
        action: 'MERGE',
        entity: 'Customer',
        entityId: survivor.id,
        customerId: survivor.id,
        summary: `Merged ${merged.map((m) => m.customerId).join(', ')} into ${survivor.customerId} (${movedSales.count} orders, ${movedIssues.count} issues moved)`,
        changes: { mergeId: record.id, reason: input.reason, merged: snapshot, before: customerDto(survivor), after: customerDto(updated) },
      });
      return { customer: customerDto(updated), movedSales: movedSales.count, movedIssues: movedIssues.count, mergeId: record.id };
    },
    { timeout: 60000 },
  );
}

export async function listMerges(customerRef?: string) {
  const rows = await prisma.customerMerge.findMany({
    where: customerRef ? { survivorId: customerRef } : {},
    include: { user: { select: { id: true, name: true } } },
    orderBy: { createdAt: 'desc' },
    take: 100,
  });
  return rows.map((r) => ({
    id: r.id,
    survivorRef: r.survivorId,
    survivorCustomerId: r.survivorCustomerId,
    mergedCustomerIds: r.mergedCustomerIds,
    movedSales: r.movedSales,
    movedIssues: r.movedIssues,
    reason: r.reason,
    user: r.user,
    createdAt: r.createdAt.toISOString(),
  }));
}
