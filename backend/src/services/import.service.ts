import ExcelJS from 'exceljs';
import { Prisma, type Customer, type ImportMode, type ImportRowStatus, type Sale } from '@prisma/client';
import type { ZodError, ZodTypeAny } from 'zod';
import { prisma, type Tx } from '../config/prisma';
import { env } from '../config/env';
import { hasPermission } from '../config/permissions';
import { IMPORT_MODULES, headerIndex, moduleFromEnum, type ImportModuleDef } from '../config/import-fields';
import type { ActorContext, ImportModuleKey } from '../types';
import {
  customerImportSchema,
  issueImportSchema,
  mainRowSchema,
  saleImportSchema,
  type CustomerImportInput,
  type IssueImportInput,
  type MainRowInput,
  type SaleImportInput,
} from '../validators/record.validator';
import { AppError, ConflictError, badRequest, forbidden, notFound } from '../utils/http-error';
import { readSpreadsheet, type ExportColumn } from '../utils/spreadsheet';
import { buildMeta } from '../utils/pagination';
import { compactKey, normalizeKey } from '../utils/strings';
import { todayUtc } from '../utils/date';
import { bufferAudits, writeAudit } from './audit.service';
import {
  addAlternatePhone,
  decideCustomerMatch,
  findById,
  findByPhone,
  findCustomerMatches,
  resolveCustomer,
  type DetailPolicy,
  type MatchCandidate,
} from './customer-identity.service';
import { applySaleUpdate, computeSaleAmounts, insertSale, isLatestOrder } from './sale.service';
import { findDuplicateIssue, insertIssue } from './issue.service';

export type Mapping = Record<string, number>;

const SCHEMAS: Record<ImportModuleKey, ZodTypeAny> = {
  main: mainRowSchema,
  customers: customerImportSchema,
  sales: saleImportSchema,
  issues: issueImportSchema,
};

interface RowResult {
  rowNumber: number;
  status: ImportRowStatus;
  message: string;
  entityId?: string | null;
  invoice?: string;
  customerId?: string;
  phone?: string;
  name?: string;
}

/* ───────────────────────── Mapping helpers ───────────────────────── */

export function suggestMapping(def: ImportModuleDef, headers: string[]): Mapping {
  const index = headerIndex(def);
  const mapping: Mapping = {};
  headers.forEach((h, i) => {
    const key = index.get(compactKey(h));
    if (key && mapping[key] === undefined) mapping[key] = i;
  });
  return mapping;
}

function validateMapping(def: ImportModuleDef, mapping: Mapping, headerCount: number) {
  const known = new Set(def.fields.map((f) => f.key));
  const used = new Map<number, string>();
  for (const [key, col] of Object.entries(mapping)) {
    if (!known.has(key)) throw badRequest(`Unknown field "${key}" in column mapping`);
    if (!Number.isInteger(col) || col < 0 || col >= headerCount) throw badRequest(`Invalid column for ${key}`);
    if (used.has(col)) throw badRequest(`Column ${col + 1} is mapped to both ${used.get(col)} and ${key}`);
    used.set(col, key);
  }
  const label = (k: string) => def.fields.find((f) => f.key === k)?.label ?? k;
  for (const req of def.requiredMappings) {
    const options = Array.isArray(req) ? req : [req];
    if (!options.some((k) => mapping[k] !== undefined)) {
      throw badRequest(`Map a column to ${options.map(label).join(' or ')}`);
    }
  }
}

function mapCells(cells: string[], mapping: Mapping): Record<string, string> {
  return Object.fromEntries(Object.entries(mapping).map(([key, col]) => [key, cells[col] ?? '']));
}

function zodMessage(error: ZodError): string {
  return [...new Set(error.issues.map((i) => i.message))].join('; ');
}

async function inChunks<T, R>(items: T[], size: number, fn: (chunk: T[]) => Promise<R[]>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) out.push(...(await fn(items.slice(i, i + size))));
  return out;
}

function requireModulePermission(def: ImportModuleDef, actor: ActorContext) {
  if (!hasPermission(actor.permissions, def.permission)) throw forbidden(`You do not have permission to upload ${def.title} data`);
}

/* ───────────────────────── Upload (parse) ───────────────────────── */

export async function uploadImport(moduleKey: ImportModuleKey, file: Express.Multer.File | undefined, actor: ActorContext) {
  const def = IMPORT_MODULES[moduleKey];
  requireModulePermission(def, actor);
  if (!file) throw badRequest('Choose an Excel (.xlsx) or CSV (.csv) file to upload');

  // Abandoned drafts are removed after a day.
  await prisma.importBatch.deleteMany({ where: { status: 'DRAFT', createdAt: { lt: new Date(Date.now() - 86400000) } } });

  const index = headerIndex(def);
  const sheet = await readSpreadsheet(file.buffer, file.originalname, (cell) => index.has(compactKey(cell)), env.IMPORT_MAX_ROWS);
  const batch = await prisma.importBatch.create({
    data: {
      module: def.enumValue,
      fileName: file.originalname.slice(0, 200),
      headerRow: sheet.headerRow,
      headers: sheet.headers,
      rawRows: sheet.rows as unknown as Prisma.InputJsonValue,
      totalRows: sheet.rows.length,
      userId: actor.userId!,
    },
  });
  return {
    batchId: batch.id,
    module: moduleKey,
    fileName: batch.fileName,
    headerRow: sheet.headerRow,
    headers: sheet.headers,
    totalRows: sheet.rows.length,
    mapping: suggestMapping(def, sheet.headers),
    sampleRows: sheet.rows.slice(0, 5).map((r) => r.cells),
  };
}

async function loadDraft(batchId: string, actor: ActorContext) {
  const batch = await prisma.importBatch.findUnique({ where: { id: batchId } });
  if (!batch) throw notFound('Upload not found. Please upload the file again.');
  const def = moduleFromEnum(batch.module);
  requireModulePermission(def, actor);
  if (batch.status !== 'DRAFT') throw badRequest('This upload has already been processed');
  if (batch.userId !== actor.userId) throw forbidden('This upload belongs to another user');
  return { batch, def, rows: (batch.rawRows ?? []) as unknown as { n: number; cells: string[] }[], headers: batch.headers as string[] };
}

/* ───────────────────────── Preview (dry run) ───────────────────────── */

interface SaleRef {
  id: string;
  customerRef: string;
  customerId: string;
  row?: number;
}

/** Read-only DB snapshot for every identifier in the file, plus an overlay for rows earlier in the file. */
class PreviewState {
  byId = new Map<string, MatchCandidate>();
  byPhone = new Map<string, MatchCandidate>();
  sales = new Map<string, SaleRef>();
  issueKeys = new Set<string>();

  static issueKey(customerRef: string, saleRef: string | null, cr: string, issue: string) {
    return `${customerRef}|${saleRef ?? ''}|${cr.toLowerCase()}|${normalizeKey(issue)}`;
  }

  async load(parsed: Record<string, unknown>[]) {
    const ids = [...new Set(parsed.map((p) => p.customerId).filter(Boolean) as string[])];
    const phones = [...new Set(parsed.map((p) => p.phone).filter(Boolean) as string[])];
    const invoices = [...new Set(parsed.map((p) => p.invoice).filter(Boolean) as string[])];
    const toCandidate = (c: Customer): MatchCandidate => ({ id: c.id, customerId: c.customerId, name: c.name, phone: c.phone });

    const [customers, aliases, phoneRows, sales] = await Promise.all([
      inChunks(ids, 5000, (chunk) => prisma.customer.findMany({ where: { customerId: { in: chunk } } })),
      inChunks(ids, 5000, (chunk) => prisma.customerIdAlias.findMany({ where: { alias: { in: chunk } }, include: { customer: true } })),
      inChunks(phones, 5000, (chunk) => prisma.customerPhone.findMany({ where: { phone: { in: chunk } }, include: { customer: true } })),
      inChunks(invoices, 5000, (chunk) =>
        prisma.sale.findMany({ where: { invoice: { in: chunk } }, select: { id: true, invoice: true, customerId: true, customer: { select: { customerId: true } } } }),
      ),
    ]);
    for (const c of customers) this.byId.set(c.customerId, toCandidate(c));
    for (const a of aliases) this.byId.set(a.alias, toCandidate(a.customer));
    for (const p of phoneRows) this.byPhone.set(p.phone, toCandidate(p.customer));
    for (const s of sales) this.sales.set(s.invoice, { id: s.id, customerRef: s.customerId, customerId: s.customer.customerId });

    const saleIds = sales.map((s) => s.id);
    const customerRefs = [...new Set([...this.byId.values(), ...this.byPhone.values()].map((c) => c.id))];
    const issues = [
      ...(await inChunks(saleIds, 5000, (chunk) => prisma.issue.findMany({ where: { saleId: { in: chunk } }, select: { customerId: true, saleId: true, cr: true, issue: true } }))),
      ...(await inChunks(customerRefs, 5000, (chunk) =>
        prisma.issue.findMany({ where: { customerId: { in: chunk }, saleId: null }, select: { customerId: true, saleId: true, cr: true, issue: true } }),
      )),
    ];
    for (const i of issues) this.issueKeys.add(PreviewState.issueKey(i.customerId, i.saleId, i.cr, i.issue));
  }
}

function previewRow(
  def: ImportModuleDef,
  r: Record<string, any>,
  rowNumber: number,
  mode: ImportMode,
  state: PreviewState,
  canCreateCustomers: boolean,
): RowResult {
  const base: RowResult = { rowNumber, status: 'ERROR', message: '', invoice: r.invoice, customerId: r.customerId, phone: r.phone, name: r.name };
  const result = (status: ImportRowStatus, message: string): RowResult => ({ ...base, status, message });
  const notes: string[] = [];

  // Issues identify their customer through the invoice when one is given.
  if (def.key === 'issues') {
    let customerRef: string;
    let saleRef: string | null = null;
    const decision = r.customerId || r.phone ? decideCustomerMatch(r, state.byId.get(r.customerId) ?? null, state.byPhone.get(r.phone) ?? null) : null;
    if (decision?.kind === 'conflict') return result('CONFLICT', decision.message);
    if (r.invoice) {
      const sale = state.sales.get(r.invoice);
      if (!sale) return result('ERROR', `Invoice ${r.invoice} not found`);
      if (decision?.kind === 'existing' && decision.customer.id !== sale.customerRef) {
        return result('CONFLICT', `Invoice ${r.invoice} belongs to ${sale.customerId}, not ${decision.customer.customerId}`);
      }
      customerRef = sale.customerRef;
      saleRef = sale.id;
    } else {
      if (!decision || decision.kind !== 'existing') return result('ERROR', 'Customer not found. Import the customer first or provide an existing invoice.');
      customerRef = decision.customer.id;
    }
    const key = PreviewState.issueKey(customerRef, saleRef, r.cr ?? '', r.issue ?? '');
    if (state.issueKeys.has(key)) return mode === 'UPDATE' ? result('UPDATED', 'Existing issue will be updated') : result('SKIPPED', 'Issue already exists');
    state.issueKeys.add(key);
    return result('CREATED', 'Issue will be created');
  }

  if (!r.customerId && !r.phone) return result('ERROR', 'Customer ID or Phone No is required');
  const decision = decideCustomerMatch(r, state.byId.get(r.customerId) ?? null, state.byPhone.get(r.phone) ?? null);
  if (decision.kind === 'conflict') return result('CONFLICT', decision.message);

  let customer: MatchCandidate;
  let newCustomer = false;
  if (decision.kind === 'new') {
    const allowCreate = def.key !== 'sales' || canCreateCustomers;
    if (!allowCreate) return result('ERROR', 'Customer not found. Create the customer first.');
    if (!r.phone) return result('ERROR', 'Phone No is required to create a new customer');
    if (!r.name) return result('ERROR', 'Name is required to create a new customer');
    customer = { id: `new:${rowNumber}`, customerId: r.customerId ?? `the new customer from row ${rowNumber}`, name: r.name, phone: r.phone };
    newCustomer = true;
  } else {
    customer = decision.customer;
    if (decision.newPhone) notes.push(`new phone added to ${customer.customerId}`);
  }

  if (def.key === 'customers') {
    if (newCustomer) {
      register();
      return result('CREATED', 'New customer');
    }
    register();
    return mode === 'UPDATE' ? result('UPDATED', ['Customer will be updated', ...notes].join('; ')) : result('SKIPPED', 'Customer already exists');
  }

  // Main and Sales: one invoice per row.
  try {
    const { warning } = computeSaleAmounts(r as MainRowInput);
    if (warning) notes.push(warning);
  } catch (e) {
    return result('ERROR', (e as Error).message);
  }

  const sale = state.sales.get(r.invoice);
  const fromFile = sale?.row ? ` (row ${sale.row})` : '';
  if (sale && sale.customerRef !== customer.id) {
    return result('CONFLICT', `Invoice ${r.invoice} already belongs to customer ${sale.customerId}${fromFile}`);
  }

  register();
  let issueNote = '';
  if (def.key === 'main' && (r.issue || r.cr)) {
    const key = PreviewState.issueKey(customer.id, sale?.id ?? `new:${rowNumber}`, r.cr ?? '', r.issue ?? '');
    if (!state.issueKeys.has(key)) {
      state.issueKeys.add(key);
      issueNote = 'issue will be logged';
    }
  }
  if (sale) {
    if (mode === 'UPDATE') return result('UPDATED', ['Invoice will be updated', issueNote, ...notes].filter(Boolean).join('; '));
    if (issueNote) return result('CREATED', ['Issue will be added to existing invoice' + fromFile, ...notes].join('; '));
    return result('SKIPPED', `Invoice already exists${fromFile}`);
  }
  state.sales.set(r.invoice, { id: `new:${rowNumber}`, customerRef: customer.id, customerId: customer.customerId, row: rowNumber });
  return result('CREATED', [newCustomer ? 'New customer and invoice' : `Invoice for ${customer.customerId}`, issueNote, ...notes].filter(Boolean).join('; '));

  function register() {
    if (r.customerId) state.byId.set(r.customerId, customer);
    if (r.phone) state.byPhone.set(r.phone, customer);
  }
}

export async function previewImport(batchId: string, mapping: Mapping, mode: ImportMode, actor: ActorContext) {
  const { batch, def, rows, headers } = await loadDraft(batchId, actor);
  validateMapping(def, mapping, headers.length);
  const schema = SCHEMAS[def.key];

  const parsed = rows.map((row) => {
    const res = schema.safeParse(mapCells(row.cells, mapping));
    return { row, ok: res.success, data: res.success ? (res.data as Record<string, unknown>) : null, error: res.success ? null : zodMessage(res.error) };
  });
  const state = new PreviewState();
  await state.load(parsed.filter((p) => p.ok).map((p) => p.data!));

  const canCreateCustomers = hasPermission(actor.permissions, 'customers.create');
  const results: RowResult[] = parsed.map((p) =>
    p.ok
      ? previewRow(def, p.data!, p.row.n, mode, state, canCreateCustomers)
      : { rowNumber: p.row.n, status: 'ERROR', message: p.error!, ...pickKeys(mapCells(p.row.cells, mapping)) },
  );
  const counts = countStatuses(results);
  await prisma.importBatch.update({ where: { id: batch.id }, data: { mapping, mode } });
  return { batchId: batch.id, totalRows: rows.length, mode, counts, rows: results };
}

function pickKeys(raw: Record<string, string>) {
  return { invoice: raw.invoice, customerId: raw.customerId, phone: raw.phone, name: raw.name };
}

function countStatuses(results: { status: ImportRowStatus }[]) {
  const counts: Record<ImportRowStatus, number> = { CREATED: 0, UPDATED: 0, SKIPPED: 0, CONFLICT: 0, ERROR: 0 };
  for (const r of results) counts[r.status]++;
  return counts;
}

/* ───────────────────────── Commit (real writes) ───────────────────────── */

interface ProcessContext {
  def: ImportModuleDef;
  mode: ImportMode;
  actor: ActorContext;
  canCreateCustomers: boolean;
}

type Processed = { status: ImportRowStatus; message: string; entityId?: string | null };

async function processSaleRow(tx: Tx, r: MainRowInput | SaleImportInput, ctx: ProcessContext): Promise<Processed> {
  const isMain = ctx.def.key === 'main';
  const notes: string[] = [];
  const existing = await tx.sale.findUnique({ where: { invoice: r.invoice }, include: { customer: true } });

  const found = await findCustomerMatches(tx, r);

  if (existing) {
    const decision = decideCustomerMatch(r, found.byId, found.byPhone);
    if (decision.kind === 'conflict') throw new ConflictError(decision.message);
    if (decision.kind === 'new' || decision.customer.id !== existing.customerId) {
      throw new ConflictError(`Invoice ${r.invoice} already belongs to customer ${existing.customer.customerId} (${existing.customer.name})`);
    }
    let customer: Customer = existing.customer;
    let status: ImportRowStatus = 'SKIPPED';
    let message = 'Invoice already exists';
    if (ctx.mode === 'UPDATE') {
      const resolved = await resolveCustomer(tx, r, { allowCreate: false, policy: 'overwriteNonEmpty', locationPolicy: 'fillBlanks', source: 'IMPORT', actor: ctx.actor, found });
      customer = resolved.customer;
      notes.push(...resolved.warnings);
      const { warning } = await applySaleUpdate(
        tx,
        { ...existing, customer },
        {
          ...r,
          // Blank cells keep the current values.
          note: r.note || undefined,
          agent: r.agent || undefined,
          delivery: { address: r.address || undefined, district: r.district || undefined, division: r.division || undefined, isdOsd: r.isdOsd ?? undefined },
        },
        ctx.actor,
        'IMPORT',
      );
      if (warning) notes.push(warning);
      status = 'UPDATED';
      message = 'Invoice updated';
    } else if (decision.newPhone && r.phone) {
      await addAlternatePhone(tx, customer, r.phone, 'IMPORT');
    }
    if (isMain && ((r as MainRowInput).issue || (r as MainRowInput).cr)) {
      const m = r as MainRowInput;
      const duplicate = await findDuplicateIssue(tx, customer.id, existing.id, m.issue, m.cr);
      if (!duplicate) {
        await insertIssue(tx, customer, existing, { date: m.date, issue: m.issue, cr: m.cr }, 'IMPORT', ctx.actor);
        if (status === 'SKIPPED') {
          status = 'CREATED';
          message = 'Issue added to existing invoice';
        } else message += '; issue logged';
      }
    }
    return { status, message: [message, ...notes].join('; '), entityId: existing.id };
  }

  const policy: DetailPolicy = ctx.mode === 'UPDATE' ? 'overwriteNonEmpty' : 'fillBlanks';
  // The delivery address of a customer's most recent order becomes their current address.
  const known = found.byId ?? found.byPhone;
  const locationPolicy: DetailPolicy = !known
    ? policy
    : (await isLatestOrder(tx, known.id, r.date))
      ? policy === 'fillBlanks'
        ? 'overwriteNonEmpty'
        : policy
      : 'fillBlanks';
  const resolved = await resolveCustomer(tx, r, {
    allowCreate: isMain || ctx.canCreateCustomers,
    policy,
    locationPolicy,
    source: 'IMPORT',
    actor: ctx.actor,
    found,
  });
  notes.push(...resolved.warnings);
  const { sale, warning } = await insertSale(
    tx,
    resolved.customer,
    { ...r, delivery: { address: r.address, district: r.district, division: r.division, isdOsd: r.isdOsd } },
    'IMPORT',
    ctx.actor,
    { invoiceChecked: true },
  );
  if (warning) notes.push(warning);
  let issueNote = '';
  if (isMain && ((r as MainRowInput).issue || (r as MainRowInput).cr)) {
    const m = r as MainRowInput;
    await insertIssue(tx, resolved.customer, sale, { date: m.date, issue: m.issue, cr: m.cr }, 'IMPORT', ctx.actor);
    issueNote = 'issue logged';
  }
  const head = resolved.created ? `New customer ${resolved.customer.customerId} and invoice created` : `Invoice created for ${resolved.customer.customerId}`;
  return { status: 'CREATED', message: [head, issueNote, ...notes].filter(Boolean).join('; '), entityId: sale.id };
}

async function processCustomerRow(tx: Tx, r: CustomerImportInput, ctx: ProcessContext): Promise<Processed> {
  if (!r.customerId && !r.phone) throw new AppError(422, 'Customer ID or Phone No is required');
  const [byId, byPhone] = await Promise.all([r.customerId ? findById(tx, r.customerId) : null, r.phone ? findByPhone(tx, r.phone) : null]);
  const decision = decideCustomerMatch(r, byId, byPhone);
  if (decision.kind === 'conflict') throw new ConflictError(decision.message);
  if (decision.kind === 'new') {
    const resolved = await resolveCustomer(tx, r, { allowCreate: true, policy: 'fillBlanks', source: 'IMPORT', actor: ctx.actor });
    return { status: 'CREATED', message: `New customer ${resolved.customer.customerId}`, entityId: resolved.customer.id };
  }
  const customer = (byId ?? byPhone)!;
  if (ctx.mode === 'SKIP') return { status: 'SKIPPED', message: `Customer ${customer.customerId} already exists`, entityId: customer.id };
  const resolved = await resolveCustomer(tx, r, { allowCreate: false, policy: 'overwriteNonEmpty', source: 'IMPORT', actor: ctx.actor });
  return resolved.updated
    ? { status: 'UPDATED', message: [`Customer ${customer.customerId} updated`, ...resolved.warnings].join('; '), entityId: customer.id }
    : { status: 'SKIPPED', message: `No changes for ${customer.customerId}`, entityId: customer.id };
}

async function processIssueRow(tx: Tx, r: IssueImportInput, ctx: ProcessContext): Promise<Processed> {
  let sale: (Sale & { customer: Customer }) | null = null;
  let customer: Customer;
  const [byId, byPhone] = await Promise.all([r.customerId ? findById(tx, r.customerId) : null, r.phone ? findByPhone(tx, r.phone) : null]);
  const decision = r.customerId || r.phone ? decideCustomerMatch(r, byId, byPhone) : null;
  if (decision?.kind === 'conflict') throw new ConflictError(decision.message);
  if (r.invoice) {
    sale = await tx.sale.findUnique({ where: { invoice: r.invoice }, include: { customer: true } });
    if (!sale) throw new AppError(404, `Invoice ${r.invoice} not found`);
    if (decision?.kind === 'existing' && decision.customer.id !== sale.customerId) {
      throw new ConflictError(`Invoice ${r.invoice} belongs to ${sale.customer.customerId}, not ${decision.customer.customerId}`);
    }
    customer = sale.customer;
  } else {
    if (!decision || decision.kind !== 'existing') throw new AppError(404, 'Customer not found. Import the customer first or provide an existing invoice.');
    customer = (byId ?? byPhone)!;
  }
  const duplicate = await findDuplicateIssue(tx, customer.id, sale?.id ?? null, r.issue, r.cr);
  if (duplicate) {
    if (ctx.mode === 'SKIP') return { status: 'SKIPPED', message: 'Issue already exists', entityId: duplicate.id };
    const data: Prisma.IssueUpdateInput = {
      ...(r.date ? { date: r.date } : {}),
      ...(r.status ? { status: r.status, resolvedAt: r.status === 'RESOLVED' || r.status === 'CLOSED' ? new Date() : null } : {}),
      ...(r.priority ? { priority: r.priority } : {}),
      ...(r.resolution ? { resolution: r.resolution } : {}),
      ...(r.note ? { note: r.note } : {}),
    };
    await tx.issue.update({ where: { id: duplicate.id }, data });
    await writeAudit(tx, ctx.actor, { action: 'UPDATE', entity: 'Issue', entityId: duplicate.id, customerId: customer.id, summary: 'Updated issue from bulk upload' });
    return { status: 'UPDATED', message: 'Issue updated', entityId: duplicate.id };
  }
  const created = await insertIssue(tx, customer, sale, { ...r, date: r.date ?? sale?.date ?? todayUtc() }, 'IMPORT', ctx.actor);
  return { status: 'CREATED', message: `Issue created for ${customer.customerId}`, entityId: created.id };
}

async function processRow(tx: Tx, data: Record<string, unknown>, ctx: ProcessContext): Promise<Processed> {
  switch (ctx.def.key) {
    case 'main':
    case 'sales':
      return processSaleRow(tx, data as MainRowInput, ctx);
    case 'customers':
      return processCustomerRow(tx, data as CustomerImportInput, ctx);
    case 'issues':
      return processIssueRow(tx, data as IssueImportInput, ctx);
  }
}

function errorResult(e: unknown): Processed {
  if (e instanceof ConflictError) return { status: 'CONFLICT', message: e.message };
  if (e instanceof AppError) return { status: 'ERROR', message: e.message };
  if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
    return { status: 'ERROR', message: 'Duplicate value: another record already uses this unique identifier' };
  }
  console.error('[import] unexpected row error', e);
  return { status: 'ERROR', message: 'Unexpected error while saving this row' };
}

const running = new Set<string>();

export async function commitImport(batchId: string, mapping: Mapping | undefined, mode: ImportMode, actor: ActorContext) {
  const { batch, def, headers } = await loadDraft(batchId, actor);
  const finalMapping = mapping ?? (batch.mapping as Mapping | null);
  if (!finalMapping) throw badRequest('Map the columns before importing');
  validateMapping(def, finalMapping, headers.length);
  const claimed = await prisma.importBatch.updateMany({
    where: { id: batch.id, status: 'DRAFT' },
    data: { status: 'PROCESSING', mapping: finalMapping, mode, startedAt: new Date() },
  });
  if (!claimed.count) throw badRequest('This upload is already being processed');
  // Processed in the background so large files do not hit HTTP timeouts; clients poll the batch.
  running.add(batch.id);
  setImmediate(() => {
    runImport(batch.id, actor)
      .catch(async (e) => {
        console.error('[import] batch failed', e);
        await prisma.importBatch
          .update({ where: { id: batch.id }, data: { status: 'FAILED', failureReason: 'Unexpected server error', completedAt: new Date() } })
          .catch(() => undefined);
      })
      .finally(() => running.delete(batch.id));
  });
  return getImportBatch(batch.id, actor);
}

/**
 * Skip mode fast path: with a few bulk lookups (the same snapshot the preview
 * uses), find rows that already exist unchanged and need no write at all, so
 * re-uploading a large file that grew by a few rows takes seconds. Anything
 * uncertain (new phone, new issue, conflicts, errors) goes through the normal
 * per-row transaction.
 */
async function findUnchangedRows(def: ImportModuleDef, parsed: { data: Record<string, unknown> | null }[]): Promise<Map<number, Processed>> {
  const result = new Map<number, Processed>();
  if (def.key !== 'main' && def.key !== 'sales' && def.key !== 'customers') return result;
  const state = new PreviewState();
  await state.load(parsed.filter((p) => p.data).map((p) => p.data!));
  parsed.forEach((p, i) => {
    const r = p.data as Record<string, any> | null;
    if (!r || (!r.customerId && !r.phone)) return;
    const decision = decideCustomerMatch(r, state.byId.get(r.customerId) ?? null, state.byPhone.get(r.phone) ?? null);
    if (decision.kind !== 'existing' || decision.newPhone) return;
    if (def.key === 'customers') {
      result.set(i, { status: 'SKIPPED', message: `Customer ${decision.customer.customerId} already exists`, entityId: decision.customer.id });
      return;
    }
    const sale = state.sales.get(r.invoice);
    if (!sale || sale.customerRef !== decision.customer.id) return;
    if (def.key === 'main' && (r.issue || r.cr) && !state.issueKeys.has(PreviewState.issueKey(sale.customerRef, sale.id, r.cr ?? '', r.issue ?? ''))) return;
    result.set(i, { status: 'SKIPPED', message: 'Invoice already exists', entityId: sale.id });
  });
  return result;
}

/**
 * Groups rows that share any identifier (phone, Customer ID or invoice), so
 * every row about the same customer or order lands on the same worker and is
 * processed in file order.
 */
function groupRows(parsed: { data: Record<string, unknown> | null }[]): string[] {
  const parent = new Map<string, string>();
  const find = (k: string): string => {
    let root = k;
    while (parent.get(root) !== root) root = parent.get(root)!;
    let node = k;
    while (node !== root) {
      const next = parent.get(node)!;
      parent.set(node, root);
      node = next;
    }
    return root;
  };
  const keysOf = (data: Record<string, unknown> | null) => {
    if (!data) return [];
    const keys: string[] = [];
    for (const [field, prefix] of [['phone', 'phone'], ['customerId', 'id'], ['invoice', 'invoice']] as const) {
      const value = data[field];
      if (typeof value === 'string' && value) keys.push(`${prefix}:${value}`);
    }
    return keys;
  };
  parsed.forEach((p) => {
    const keys = keysOf(p.data);
    for (const k of keys) if (!parent.has(k)) parent.set(k, k);
    for (let j = 1; j < keys.length; j++) {
      const a = find(keys[0]);
      const b = find(keys[j]);
      if (a !== b) parent.set(b, a);
    }
  });
  return parsed.map((p, i) => {
    const keys = keysOf(p.data);
    return keys.length ? find(keys[0]) : `row:${i}`;
  });
}

function hashKey(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * Runs an import to completion. Rows are processed by a small pool of workers
 * (IMPORT_CONCURRENCY); all rows of one customer go to the same worker in file
 * order, so linking, address history and duplicate checks behave exactly as in
 * a sequential run. Each row is still its own transaction.
 */
export async function runImport(batchId: string, actor: ActorContext) {
  const batch = await prisma.importBatch.findUniqueOrThrow({ where: { id: batchId } });
  const def = moduleFromEnum(batch.module);
  const mapping = batch.mapping as Mapping;
  const headers = batch.headers as string[];
  const rows = (batch.rawRows ?? []) as unknown as { n: number; cells: string[] }[];
  const schema = SCHEMAS[def.key];
  const ctx: ProcessContext = { def, mode: batch.mode ?? 'SKIP', actor, canCreateCustomers: hasPermission(actor.permissions, 'customers.create') };
  const counts = countStatuses([]);
  let pending: Prisma.ImportRowCreateManyInput[] = [];
  let pendingAudits: Prisma.AuditLogCreateManyInput[] = [];
  let processed = 0;

  // Validate everything up front, then split rows into per-worker queues.
  const parsed = rows.map((row) => {
    const result = schema.safeParse(mapCells(row.cells, mapping));
    return result.success ? { data: result.data as Record<string, unknown>, error: null } : { data: null, error: zodMessage(result.error) };
  });
  const skipped = ctx.mode === 'SKIP' ? await findUnchangedRows(def, parsed) : new Map<number, Processed>();
  const workers = Math.max(1, Math.min(env.IMPORT_CONCURRENCY, rows.length));
  const queues: number[][] = Array.from({ length: workers }, () => []);
  const groups = groupRows(parsed);
  parsed.forEach((_, i) => queues[hashKey(groups[i]) % workers].push(i));

  // Results are written in batches; flushes are chained so they never overlap.
  let flushing: Promise<void> = Promise.resolve();
  let flushQueued = false;
  const flush = () => {
    flushQueued = true;
    flushing = flushing.then(async () => {
      flushQueued = false;
      const batchRows = pending;
      const audits = pendingAudits;
      pending = [];
      pendingAudits = [];
      if (batchRows.length) await prisma.importRow.createMany({ data: batchRows });
      if (audits.length) await prisma.auditLog.createMany({ data: audits });
      await prisma.importBatch.update({
        where: { id: batchId },
        data: {
          processedRows: processed,
          createdCount: counts.CREATED,
          updatedCount: counts.UPDATED,
          skippedCount: counts.SKIPPED,
          conflictCount: counts.CONFLICT,
          errorCount: counts.ERROR,
        },
      });
    });
    return flushing;
  };

  await Promise.all(
    queues.map(async (queue) => {
      for (const i of queue) {
        const row = rows[i];
        const p = parsed[i];
        const outcome: Processed = skipped.get(i) ?? (p.data ? await attempt(p.data) : { status: 'ERROR', message: p.error! });
        counts[outcome.status]++;
        processed++;
        pending.push({
          batchId,
          rowNumber: row.n,
          status: outcome.status,
          message: outcome.message.slice(0, 1000),
          entityId: outcome.entityId ?? null,
          data: Object.fromEntries(headers.map((h, idx) => [h || `Column ${idx + 1}`, row.cells[idx] ?? ''])),
        });
        // Write results in the background; only wait when a large backlog builds up.
        if (pending.length >= 250 && !flushQueued) void flush();
        if (pending.length >= 5000) await flushing;
      }
    }),
  );
  await flush();
  await flushing;

  const hasProblems = counts.CONFLICT + counts.ERROR > 0;
  await prisma.importBatch.update({
    where: { id: batchId },
    data: { status: hasProblems ? 'COMPLETED_WITH_ERRORS' : 'COMPLETED', completedAt: new Date(), rawRows: Prisma.DbNull },
  });
  await writeAudit(prisma, actor, {
    action: 'IMPORT',
    entity: 'ImportBatch',
    entityId: batchId,
    summary: `Imported ${def.title} file "${batch.fileName}": ${counts.CREATED} created, ${counts.UPDATED} updated, ${counts.SKIPPED} skipped, ${counts.CONFLICT} conflicts, ${counts.ERROR} errors`,
    changes: { counts, mode: ctx.mode },
  });

  async function attempt(data: Record<string, unknown>): Promise<Processed> {
    // Each row is atomic: the customer, invoice and issue of a row succeed or fail together.
    // A unique-key race with another worker (e.g. the same new phone in two rows) is retried;
    // the retry then finds the record the other worker created.
    for (let tries = 0; tries < 3; tries++) {
      try {
        // Audit entries are buffered and written in batches once the row has committed.
        const { result, entries } = await bufferAudits(() =>
          prisma.$transaction((tx) => processRow(tx, data, ctx), { timeout: 30000, maxWait: 20000 }),
        );
        pendingAudits.push(...entries);
        return result;
      } catch (e) {
        const retryable = e instanceof Prisma.PrismaClientKnownRequestError && (e.code === 'P2002' || e.code === 'P2034');
        if (!retryable || tries === 2) return errorResult(e);
        await new Promise((r) => setTimeout(r, 20 + Math.random() * 80));
      }
    }
    return { status: 'ERROR', message: 'Unable to save row' };
  }
}

/** Marks imports interrupted by a server restart as failed. Already processed rows remain saved. */
export async function recoverInterruptedImports() {
  await prisma.importBatch.updateMany({
    where: { status: 'PROCESSING', id: { notIn: [...running] } },
    data: {
      status: 'FAILED',
      completedAt: new Date(),
      failureReason: 'The server restarted while this import was running. Processed rows were saved; re-upload the file in Skip mode to finish the remaining rows.',
    },
  });
}

/* ───────────────────────── History ───────────────────────── */

function batchDto(b: Prisma.ImportBatchGetPayload<{ include: { user: { select: { id: true; name: true } } } }>) {
  const def = moduleFromEnum(b.module);
  return {
    id: b.id,
    module: def.key,
    moduleTitle: def.title,
    fileName: b.fileName,
    status: b.status,
    mode: b.mode,
    totalRows: b.totalRows,
    processedRows: b.processedRows,
    counts: { CREATED: b.createdCount, UPDATED: b.updatedCount, SKIPPED: b.skippedCount, CONFLICT: b.conflictCount, ERROR: b.errorCount },
    failureReason: b.failureReason,
    user: b.user,
    createdAt: b.createdAt.toISOString(),
    startedAt: b.startedAt?.toISOString() ?? null,
    completedAt: b.completedAt?.toISOString() ?? null,
  };
}

function canViewAll(actor: ActorContext) {
  return hasPermission(actor.permissions, 'imports.view');
}

export async function getImportBatch(batchId: string, actor: ActorContext) {
  const batch = await prisma.importBatch.findUnique({ where: { id: batchId }, include: { user: { select: { id: true, name: true } } } });
  if (!batch || (!canViewAll(actor) && batch.userId !== actor.userId)) throw notFound('Import not found');
  return batchDto(batch);
}

export async function listImportBatches(
  query: { page: number; pageSize: number; module?: string; status?: string },
  actor: ActorContext,
) {
  const where: Prisma.ImportBatchWhereInput = {
    status: query.status ? (query.status as Prisma.EnumImportStatusFilter['equals']) : { not: 'DRAFT' },
    ...(query.module && query.module in IMPORT_MODULES ? { module: IMPORT_MODULES[query.module as ImportModuleKey].enumValue } : {}),
    ...(canViewAll(actor) ? {} : { userId: actor.userId! }),
  };
  const [total, rows] = await Promise.all([
    prisma.importBatch.count({ where }),
    prisma.importBatch.findMany({
      where,
      include: { user: { select: { id: true, name: true } } },
      orderBy: { createdAt: 'desc' },
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
  ]);
  return { data: rows.map(batchDto), meta: buildMeta(query.page, query.pageSize, total) };
}

export async function listImportRows(batchId: string, query: { page: number; pageSize: number; status: ImportRowStatus[] }, actor: ActorContext) {
  await getImportBatch(batchId, actor);
  const where: Prisma.ImportRowWhereInput = { batchId, ...(query.status.length ? { status: { in: query.status } } : {}) };
  const [total, rows] = await Promise.all([
    prisma.importRow.count({ where }),
    prisma.importRow.findMany({ where, orderBy: { rowNumber: 'asc' }, skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
  ]);
  return {
    data: rows.map((r) => ({ id: r.id, rowNumber: r.rowNumber, status: r.status, message: r.message, data: r.data, entityId: r.entityId })),
    meta: buildMeta(query.page, query.pageSize, total),
  };
}

/** Rows for the "download errors" file: original columns plus Row, Status and Message. */
export async function importRowsForExport(batchId: string, statuses: ImportRowStatus[], actor: ActorContext) {
  const batch = await prisma.importBatch.findUnique({ where: { id: batchId } });
  if (!batch || (!canViewAll(actor) && batch.userId !== actor.userId)) throw notFound('Import not found');
  const rows = await prisma.importRow.findMany({
    where: { batchId, ...(statuses.length ? { status: { in: statuses } } : {}) },
    orderBy: { rowNumber: 'asc' },
  });
  const headers = (batch.headers as string[]).map((h, i) => h || `Column ${i + 1}`);
  const columns: ExportColumn[] = [
    ...headers.map((h) => ({ key: `col:${h}`, label: h, type: 'text' as const })),
    { key: '__row', label: 'Source Row', type: 'number' },
    { key: '__status', label: 'Import Status', type: 'text' },
    { key: '__message', label: 'Import Message', type: 'text', width: 60 },
  ];
  const data = rows.map((r) => {
    const values = r.data as Record<string, string>;
    return {
      ...Object.fromEntries(headers.map((h) => [`col:${h}`, values[h] ?? ''])),
      __row: r.rowNumber,
      __status: r.status,
      __message: r.message,
    };
  });
  return { batch, columns, data };
}

export async function cancelDraft(batchId: string, actor: ActorContext) {
  const { batch } = await loadDraft(batchId, actor);
  await prisma.importBatch.delete({ where: { id: batch.id } });
}

/* ───────────────────────── Templates ───────────────────────── */

export async function buildTemplate(moduleKey: ImportModuleKey, format: 'xlsx' | 'csv'): Promise<{ buffer: Buffer; fileName: string; contentType: string }> {
  const def = IMPORT_MODULES[moduleKey];
  const base = `${moduleKey}-import-template`;
  if (format === 'csv') {
    const header = def.fields.map((f) => (/[",]/.test(f.label) ? `"${f.label.replace(/"/g, '""')}"` : f.label)).join(',');
    return { buffer: Buffer.from('﻿' + header + '\r\n', 'utf8'), fileName: `${base}.csv`, contentType: 'text/csv; charset=utf-8' };
  }
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Centralized CRM';
  const sheet = workbook.addWorksheet(def.title, { views: [{ state: 'frozen', ySplit: 1 }] });
  sheet.columns = def.fields.map((f) => ({
    header: f.label,
    key: f.key,
    width: Math.max(14, f.label.length + 6),
    style: f.text ? { numFmt: '@' } : {},
  }));
  const header = sheet.getRow(1);
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F2937' } };
  def.fields.forEach((f, i) => {
    if (!f.options) return;
    const letter = sheet.getColumn(i + 1).letter;
    for (let r = 2; r <= 2000; r++) {
      sheet.getCell(`${letter}${r}`).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: [`"${f.options.join(',')}"`],
        showErrorMessage: true,
        errorTitle: f.label,
        error: `Choose one of: ${f.options.join(', ')}`,
      };
    }
  });

  const help = workbook.addWorksheet('Instructions');
  help.columns = [
    { header: 'Column', key: 'label', width: 18 },
    { header: 'Required', key: 'required', width: 14 },
    { header: 'Format / notes', key: 'hint', width: 90 },
  ];
  help.getRow(1).font = { bold: true };
  const required = new Set(def.requiredMappings.flatMap((r) => (Array.isArray(r) ? [] : [r])));
  const oneOf = def.requiredMappings.filter(Array.isArray) as string[][];
  for (const f of def.fields) {
    const group = oneOf.find((g) => g.includes(f.key));
    help.addRow({
      label: f.label,
      required: required.has(f.key) ? 'Yes' : group ? `One of: ${group.map((k) => def.fields.find((x) => x.key === k)?.label).join(' / ')}` : 'No',
      hint: f.hint,
    });
  }
  help.addRow({});
  help.addRow({ label: 'Tips', hint: 'Keep the header row as row 1 on the first sheet. Store phone numbers, invoices and IDs as text so leading zeros are kept.' });
  help.addRow({ hint: `Up to ${env.IMPORT_MAX_ROWS.toLocaleString()} rows and ${env.IMPORT_MAX_FILE_MB} MB per file. Re-uploading the same file in Skip mode never creates duplicates.` });
  return {
    buffer: Buffer.from(await workbook.xlsx.writeBuffer()),
    fileName: `${base}.xlsx`,
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  };
}

export function moduleFields(moduleKey: ImportModuleKey) {
  const def = IMPORT_MODULES[moduleKey];
  return {
    module: moduleKey,
    title: def.title,
    fields: def.fields.map((f) => ({ key: f.key, label: f.label, hint: f.hint })),
    requiredMappings: def.requiredMappings,
  };
}

