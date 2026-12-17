import type { Customer, IsdOsd, RecordSource } from '@prisma/client';
import type { Tx } from '../config/prisma';
import type { ActorContext } from '../types';
import { AppError, ConflictError, validationError } from '../utils/http-error';
import { normalizeLocation } from '../utils/bd-geo';
import { normalizeKey } from '../utils/strings';
import { generateCustomerId } from './customer-id.service';
import { writeAudit } from './audit.service';

/** Customer details as they arrive from a form or spreadsheet row (already normalized by Zod). */
export interface CustomerInput {
  customerId?: string;
  phone?: string;
  name?: string;
  address?: string;
  ld?: string;
  riskCheck?: string;
  isdOsd?: IsdOsd | null;
  district?: string;
  division?: string;
}

/**
 * How provided details are applied to an existing customer:
 *  - overwrite:          manual entry — every provided field replaces the stored value (blank clears it)
 *  - overwriteNonEmpty:  import in UPDATE mode — non-blank values replace stored values
 *  - fillBlanks:         import in SKIP mode — values only fill fields that are currently blank
 */
export type DetailPolicy = 'overwrite' | 'overwriteNonEmpty' | 'fillBlanks';

export interface MatchCandidate {
  id: string;
  customerId: string;
  name: string;
  phone: string;
}

export type MatchDecision =
  | { kind: 'existing'; customer: MatchCandidate; newPhone: boolean }
  | { kind: 'new' }
  | { kind: 'conflict'; message: string };

/**
 * Pure identity decision shared by real writes and the import dry-run preview.
 * A Customer ID and phone that point to different customers is a conflict and
 * is never merged automatically.
 */
export function decideCustomerMatch(
  input: { customerId?: string; phone?: string },
  byId: MatchCandidate | null,
  byPhone: MatchCandidate | null,
): MatchDecision {
  if (byId && byPhone && byId.id !== byPhone.id) {
    return {
      kind: 'conflict',
      message:
        `Customer ID ${input.customerId} belongs to ${byId.name} (${byId.phone}), ` +
        `but phone ${input.phone} belongs to ${byPhone.customerId} (${byPhone.name}). Review and merge manually if needed.`,
    };
  }
  if (byId) return { kind: 'existing', customer: byId, newPhone: Boolean(input.phone && !byPhone) };
  if (byPhone && input.customerId) {
    return {
      kind: 'conflict',
      message: `Phone ${input.phone} belongs to ${byPhone.customerId} (${byPhone.name}), but the record has Customer ID ${input.customerId}.`,
    };
  }
  if (byPhone) return { kind: 'existing', customer: byPhone, newPhone: false };
  return { kind: 'new' };
}

export async function findById(tx: Tx, customerId: string): Promise<Customer | null> {
  const direct = await tx.customer.findUnique({ where: { customerId } });
  if (direct) return direct;
  const alias = await tx.customerIdAlias.findUnique({ where: { alias: customerId }, include: { customer: true } });
  return alias?.customer ?? null;
}

export async function findByPhone(tx: Tx, phone: string): Promise<Customer | null> {
  // One query (EXISTS on the unique phone index) instead of phone row + customer row.
  return tx.customer.findFirst({ where: { phones: { some: { phone } } } });
}

export const addressKey = (address: string) => normalizeKey(address).slice(0, 300);

export interface LocationInput {
  address: string;
  district: string;
  division: string;
  isdOsd: IsdOsd | null;
}

/** Adds an address to the customer's history (deduplicated) and optionally marks it current. */
export async function recordAddress(
  tx: Tx,
  customerId: string,
  loc: LocationInput,
  source: RecordSource,
  makeCurrent: boolean,
  opts: { newCustomer?: boolean } = {},
) {
  if (!loc.address) return;
  const key = addressKey(loc.address);
  if (!key) return;
  if (makeCurrent && !opts.newCustomer) {
    await tx.customerAddress.updateMany({ where: { customerId, isCurrent: true, NOT: { addressKey: key } }, data: { isCurrent: false } });
  }
  await tx.customerAddress.upsert({
    where: { customerId_addressKey: { customerId, addressKey: key } },
    create: { customerId, addressKey: key, address: loc.address, district: loc.district, division: loc.division, isdOsd: loc.isdOsd, source, isCurrent: makeCurrent },
    update: {
      lastUsedAt: new Date(),
      ...(loc.district ? { district: loc.district } : {}),
      ...(loc.division ? { division: loc.division } : {}),
      ...(loc.isdOsd ? { isdOsd: loc.isdOsd } : {}),
      ...(makeCurrent ? { isCurrent: true } : {}),
    },
  });
}

/** Makes `phone` the customer's primary number, keeping the previous one in contact history. */
export async function setPrimaryPhone(tx: Tx, customer: Customer, phone: string, source: RecordSource): Promise<void> {
  if (phone === customer.phone) return;
  const owner = await tx.customerPhone.findUnique({ where: { phone }, include: { customer: true } });
  if (owner && owner.customerId !== customer.id) {
    throw new ConflictError(`Phone ${phone} already belongs to customer ${owner.customer.customerId} (${owner.customer.name})`, {
      customerRef: owner.customerId,
    });
  }
  await tx.customerPhone.updateMany({ where: { customerId: customer.id, isPrimary: true }, data: { isPrimary: false } });
  await tx.customerPhone.upsert({
    where: { phone },
    create: { customerId: customer.id, phone, isPrimary: true, source },
    update: { isPrimary: true, lastUsedAt: new Date() },
  });
  await tx.customer.update({ where: { id: customer.id }, data: { phone } });
}

/** Records an additional number for a customer (e.g. a new phone seen on an order). */
export async function addAlternatePhone(tx: Tx, customer: Customer, phone: string, source: RecordSource): Promise<boolean> {
  const owner = await tx.customerPhone.findUnique({ where: { phone }, include: { customer: true } });
  if (owner) {
    if (owner.customerId !== customer.id) {
      throw new ConflictError(`Phone ${phone} already belongs to customer ${owner.customer.customerId} (${owner.customer.name})`);
    }
    await tx.customerPhone.update({ where: { id: owner.id }, data: { lastUsedAt: new Date() } });
    return false;
  }
  await tx.customerPhone.create({ data: { customerId: customer.id, phone, isPrimary: false, source } });
  return true;
}

export interface CreateCustomerArgs extends CustomerInput {
  name: string;
  phone: string;
}

export async function createCustomer(
  tx: Tx,
  input: CreateCustomerArgs,
  source: RecordSource,
  actor: ActorContext | null,
  /** Set when the caller already confirmed the phone and Customer ID are unused (unique indexes still guard races). */
  opts: { identifiersChecked?: boolean } = {},
): Promise<Customer> {
  if (!opts.identifiersChecked) {
    const owner = await tx.customerPhone.findUnique({ where: { phone: input.phone }, include: { customer: true } });
    if (owner) {
      throw new ConflictError(`Phone ${input.phone} already belongs to customer ${owner.customer.customerId} (${owner.customer.name})`, {
        customerRef: owner.customerId,
      });
    }
  }
  let customerId = input.customerId;
  if (customerId) {
    if (!opts.identifiersChecked && (await findById(tx, customerId))) throw new ConflictError(`Customer ID ${customerId} already exists`);
  } else {
    customerId = await generateCustomerId(tx);
  }
  const loc = normalizeLocation(input.district ?? '', input.division ?? '');
  const address = input.address ?? '';
  const customer = await tx.customer.create({
    data: {
      customerId,
      name: input.name,
      phone: input.phone,
      address,
      ld: input.ld ?? '',
      riskCheck: input.riskCheck ?? '',
      isdOsd: input.isdOsd ?? null,
      district: loc.district,
      division: loc.division,
      phones: { create: { phone: input.phone, isPrimary: true, source } },
    },
  });
  await recordAddress(tx, customer.id, { address, district: loc.district, division: loc.division, isdOsd: input.isdOsd ?? null }, source, true, { newCustomer: true });
  await writeAudit(tx, actor, {
    action: 'CREATE',
    entity: 'Customer',
    entityId: customer.id,
    customerId: customer.id,
    summary: `Created customer ${customer.customerId} (${customer.name})${source === 'IMPORT' ? ' from bulk upload' : ''}`,
  });
  return customer;
}

const PROFILE_FIELDS = ['name', 'ld', 'riskCheck'] as const;
const LOCATION_FIELDS = ['address', 'district', 'division', 'isdOsd'] as const;

function pick(policy: DetailPolicy, current: string | null, incoming: string | null | undefined): string | null | undefined {
  if (incoming === undefined) return undefined;
  if (policy === 'overwrite') return incoming === current ? undefined : incoming;
  if (incoming === null || incoming === '') return undefined;
  if (policy === 'fillBlanks' && current) return undefined;
  return incoming === current ? undefined : incoming;
}

/**
 * Applies provided details to an existing customer. `policy` governs name, LD
 * and Risk Check; `locationPolicy` governs address, district, division and
 * ISD/OSD. A provided address is always added to the address history.
 */
export async function applyCustomerDetails(
  tx: Tx,
  customer: Customer,
  input: CustomerInput,
  policy: DetailPolicy,
  locationPolicy: DetailPolicy,
  source: RecordSource,
): Promise<{ customer: Customer; changes: Record<string, { from: unknown; to: unknown }>; warnings: string[] }> {
  const warnings: string[] = [];
  const data: Record<string, unknown> = {};
  for (const key of PROFILE_FIELDS) {
    const value = pick(policy, customer[key], input[key]);
    if (value !== undefined && !(key === 'name' && !value)) data[key] = value;
  }
  if (policy === 'fillBlanks' && input.name && normalizeKey(input.name) !== normalizeKey(customer.name)) {
    warnings.push(`Name "${input.name}" differs from the existing profile name "${customer.name}"`);
  }

  const loc = normalizeLocation(input.district ?? '', input.division ?? '');
  const incoming: Record<(typeof LOCATION_FIELDS)[number], string | null | undefined> = {
    address: input.address,
    district: input.district === undefined ? undefined : loc.district,
    // A known district implies its division when none was provided.
    division: input.division === undefined && !(input.district && loc.division) ? undefined : loc.division,
    isdOsd: input.isdOsd,
  };
  for (const key of LOCATION_FIELDS) {
    const value = pick(locationPolicy, customer[key] as string | null, incoming[key]);
    if (value !== undefined) data[key] = key === 'isdOsd' ? value || null : value;
  }

  if (input.address) {
    await recordAddress(
      tx,
      customer.id,
      {
        address: input.address,
        district: loc.district || customer.district,
        division: loc.division || customer.division,
        isdOsd: input.isdOsd ?? customer.isdOsd,
      },
      source,
      data.address !== undefined,
    );
  }

  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const [key, to] of Object.entries(data)) changes[key] = { from: customer[key as keyof Customer], to };
  if (!Object.keys(data).length) return { customer, changes, warnings };
  const updated = await tx.customer.update({ where: { id: customer.id }, data });
  return { customer: updated, changes, warnings };
}

/** Looks up the customers matching a Customer ID and a phone number (either may be absent). */
export async function findCustomerMatches(tx: Tx, input: { customerId?: string; phone?: string }) {
  const [byId, byPhone] = await Promise.all([
    input.customerId ? findById(tx, input.customerId) : Promise.resolve(null),
    input.phone ? findByPhone(tx, input.phone) : Promise.resolve(null),
  ]);
  return { byId, byPhone };
}

export interface ResolveOptions {
  allowCreate: boolean;
  policy: DetailPolicy;
  source: RecordSource;
  actor: ActorContext | null;
  /** Policy for address/district/division/ISD-OSD. Defaults to `policy`. */
  locationPolicy?: DetailPolicy;
  /** Customers the caller already looked up by Customer ID and phone (saves two queries). */
  found?: { byId: Customer | null; byPhone: Customer | null };
}

export interface ResolveResult {
  customer: Customer;
  created: boolean;
  updated: boolean;
  warnings: string[];
}

/**
 * Finds the customer referenced by a Customer ID and/or phone number, creating
 * one when allowed. Throws ConflictError when identifiers disagree.
 */
export async function resolveCustomer(tx: Tx, input: CustomerInput, opts: ResolveOptions): Promise<ResolveResult> {
  if (!input.customerId && !input.phone) throw validationError('Customer ID or Phone No is required');
  const { byId, byPhone } = opts.found ?? (await findCustomerMatches(tx, input));
  const decision = decideCustomerMatch(input, byId, byPhone);

  if (decision.kind === 'conflict') throw new ConflictError(decision.message);

  if (decision.kind === 'new') {
    if (!opts.allowCreate) {
      throw new AppError(404, 'Customer not found. Create the customer first or use the Main Data upload.', 'CUSTOMER_NOT_FOUND');
    }
    if (!input.phone) throw validationError('Phone No is required to create a new customer');
    if (!input.name) throw validationError('Name is required to create a new customer');
    // Both identifiers were just looked up and are unused.
    const customer = await createCustomer(tx, { ...input, name: input.name, phone: input.phone }, opts.source, opts.actor, { identifiersChecked: true });
    return { customer, created: true, updated: false, warnings: [] };
  }

  let customer = byId ?? byPhone!;
  const warnings: string[] = [];
  let phoneAdded = false;
  if (decision.newPhone && input.phone) {
    if (opts.policy === 'overwrite') {
      await setPrimaryPhone(tx, customer, input.phone, opts.source);
      customer = { ...customer, phone: input.phone };
    } else {
      phoneAdded = await addAlternatePhone(tx, customer, input.phone, opts.source);
      if (phoneAdded) warnings.push(`New phone ${input.phone} added to ${customer.customerId}'s contact history`);
    }
  }
  const applied = await applyCustomerDetails(tx, customer, input, opts.policy, opts.locationPolicy ?? opts.policy, opts.source);
  warnings.push(...applied.warnings);
  const changed = Object.keys(applied.changes).length > 0 || decision.newPhone;
  if (changed) {
    await writeAudit(tx, opts.actor, {
      action: 'UPDATE',
      entity: 'Customer',
      entityId: customer.id,
      customerId: customer.id,
      summary: `Updated customer ${customer.customerId}${opts.source === 'IMPORT' ? ' from bulk upload' : ''}`,
      changes: { ...applied.changes, ...(decision.newPhone ? { phone: { from: null, to: input.phone } } : {}) },
    });
  }
  return { customer: applied.customer, created: false, updated: changed, warnings };
}
