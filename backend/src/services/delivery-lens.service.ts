import type { Prisma, RiskCheck } from '@prisma/client';
import { prisma } from '../config/prisma';
import { DELIVERY_LENS_DEFAULTS, DELIVERY_LENS_KEYS } from '../config/constants';
import type { ActorContext } from '../types';
import type { DeliveryLensUpdateInput } from '../validators/admin.validator';
import { AppError, badRequest, notFound } from '../utils/http-error';
import { customerDto } from '../utils/serializers';
import { decryptSecret, encryptSecret, maskSecret } from '../utils/secret-box';
import { normalizePhone } from '../utils/phone';
import { writeAudit } from './audit.service';

/*
 * Delivery Lens (deliverylensbd.com) reports a phone number's parcel history across Bangladeshi couriers
 * (delivered / cancelled counts, success rate, fraud reports) and an overall risk level.
 * The API token never leaves the server: the browser only sees a masked preview.
 */

const TIMEOUT_MS = 20_000;

/* ───────────────────────── Settings ───────────────────────── */

interface DeliveryLensConfig {
  url: string;
  token: string | null;
  /** A token is saved but cannot be decrypted (JWT_SECRET changed); it must be entered again. */
  tokenUnreadable: boolean;
}

async function getConfig(): Promise<DeliveryLensConfig> {
  const rows = await prisma.setting.findMany({ where: { key: { in: Object.values(DELIVERY_LENS_KEYS) } } });
  const map = new Map(rows.map((r) => [r.key, r.value]));
  const url = typeof map.get(DELIVERY_LENS_KEYS.url) === 'string' ? (map.get(DELIVERY_LENS_KEYS.url) as string) : DELIVERY_LENS_DEFAULTS.url;
  const stored = map.get(DELIVERY_LENS_KEYS.token);
  const token = typeof stored === 'string' && stored ? decryptSecret(stored) : null;
  return { url, token, tokenUnreadable: typeof stored === 'string' && Boolean(stored) && !token };
}

export async function isDeliveryLensConfigured() {
  return Boolean((await getConfig()).token);
}

export async function getDeliveryLensView() {
  const config = await getConfig();
  const updated = await prisma.setting.findUnique({ where: { key: DELIVERY_LENS_KEYS.token }, select: { updatedAt: true } });
  return {
    url: config.url,
    defaultUrl: DELIVERY_LENS_DEFAULTS.url,
    tokenConfigured: Boolean(config.token),
    tokenPreview: config.token ? maskSecret(config.token) : '',
    tokenUnreadable: config.tokenUnreadable,
    tokenUpdatedAt: config.token && updated ? updated.updatedAt.toISOString() : null,
  };
}

export async function updateDeliveryLensSettings(input: DeliveryLensUpdateInput, actor: ActorContext) {
  const before = await getDeliveryLensView();
  const entries: [string, string][] = [];
  if (input.url !== undefined) entries.push([DELIVERY_LENS_KEYS.url, input.url]);
  if (input.token) entries.push([DELIVERY_LENS_KEYS.token, encryptSecret(input.token)]);
  else if (input.clearToken) entries.push([DELIVERY_LENS_KEYS.token, '']);

  await prisma.$transaction(async (tx) => {
    for (const [key, value] of entries) {
      await tx.setting.upsert({ where: { key }, create: { key, value }, update: { value } });
    }
    const tokenChange = input.token ? 'replaced' : input.clearToken ? 'removed' : undefined;
    await writeAudit(tx, actor, {
      action: 'UPDATE',
      entity: 'Settings',
      summary: `Updated Delivery Lens connection${tokenChange ? ` (API token ${tokenChange})` : ''}`,
      // Only the masked preview is audited, never the token itself.
      changes: {
        ...(input.url !== undefined && input.url !== before.url ? { url: { from: before.url, to: input.url } } : {}),
        ...(tokenChange ? { token: { from: before.tokenPreview || '(none)', to: input.token ? maskSecret(input.token) : '(none)' } } : {}),
      },
    });
  });
  return getDeliveryLensView();
}

/* ───────────────────────── API client ───────────────────────── */

export interface FraudReport {
  id: string;
  name: string;
  phone: string;
  details: string;
  consignmentId: string;
  image: string;
  categories: string[];
  createdAt: string;
}

export interface CourierStat {
  courier: string;
  slug: string;
  logo: string;
  total: number;
  success: number;
  cancel: number;
  successRate: number;
  rating: string;
  fraudFound: boolean;
  fraudCount: number;
  fraudMessage: string;
  fraudReports: FraudReport[];
}

export interface DeliveryLensResult {
  phone: string;
  risk: string;
  total: number;
  success: number;
  cancel: number;
  successRate: number;
  fraudFound: boolean;
  fraudCount: number;
  fraudMessage: string;
  couriers: CourierStat[];
}

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');
const num = (v: unknown) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.replace('%', '')) : NaN;
  return Number.isFinite(n) ? n : 0;
};
const bool = (v: unknown) => v === true || v === 'true' || v === 1;
const round1 = (n: number) => Math.round(n * 10) / 10;

function normalizeFraudReport(value: unknown): FraudReport {
  const r = obj(value);
  const raw = obj(r.raw);
  const labels = [...arr(raw.category_labels).map(str), str(raw.category_label)].filter(Boolean);
  return {
    id: str(r.id),
    name: str(r.name),
    phone: str(r.phone),
    details: str(r.details),
    consignmentId: str(r.consignmentId),
    image: str(r.image),
    categories: [...new Set(labels)],
    createdAt: str(r.createdAt),
  };
}

/** Maps a Delivery Lens `data` object to a stable shape; tolerant of missing fields and numeric strings. */
export function normalizeDeliveryLensData(value: unknown): DeliveryLensResult {
  const d = obj(value);
  const total = num(d.total);
  const success = num(d.success);
  return {
    phone: str(d.phone),
    risk: str(d.risk).toUpperCase(),
    total,
    success,
    cancel: num(d.cancel),
    successRate: round1(d.successRate === undefined && total ? (success / total) * 100 : num(d.successRate)),
    fraudFound: bool(d.fraudFound),
    fraudCount: num(d.fraudCount),
    fraudMessage: str(d.fraudMessage),
    couriers: arr(d.couriers).map((value) => {
      const c = obj(value);
      return {
        courier: str(c.courier),
        slug: str(c.slug),
        logo: /^https:\/\//i.test(str(c.logo)) ? str(c.logo) : '',
        total: num(c.total),
        success: num(c.success),
        cancel: num(c.cancel),
        successRate: round1(num(c.successRate)),
        rating: str(c.rating),
        fraudFound: bool(c.fraudFound),
        fraudCount: num(c.fraudCount),
        fraudMessage: str(c.fraudMessage),
        fraudReports: arr(c.fraudReports).map(normalizeFraudReport),
      };
    }),
  };
}

const providerError = (message: string, code: string, status = 502) => new AppError(status, message, code);

/** Looks up a phone number on Delivery Lens. Returns the provider's raw `data` and the normalized result. */
export async function lookupPhone(phoneInput: string): Promise<{ raw: Json; result: DeliveryLensResult }> {
  const phone = normalizePhone(phoneInput);
  if (!phone) throw badRequest('Enter a valid Bangladeshi mobile number (01XXXXXXXXX)');
  const config = await getConfig();
  if (!config.token) {
    throw new AppError(
      409,
      config.tokenUnreadable
        ? 'The saved Delivery Lens token can no longer be read. An administrator needs to enter it again in Settings.'
        : 'Delivery Lens is not connected. An administrator can add the API token in Settings → Delivery Lens.',
      'DELIVERY_LENS_NOT_CONFIGURED',
    );
  }

  let res: Response;
  try {
    res = await fetch(config.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'x-api-token': config.token },
      body: JSON.stringify({ phone }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e) {
    const name = (e as Error)?.name;
    if (name === 'TimeoutError' || name === 'AbortError') {
      throw providerError(`Delivery Lens did not respond within ${TIMEOUT_MS / 1000} seconds. Please try again.`, 'DELIVERY_LENS_TIMEOUT', 504);
    }
    throw providerError('Could not reach Delivery Lens. Check the server’s internet connection and the API URL in Settings.', 'DELIVERY_LENS_UNREACHABLE');
  }

  const body = obj(await res.json().catch(() => null));
  const providerMessage = str(body.message) || str(body.error);
  if (res.status === 401 || res.status === 403) {
    throw providerError('Delivery Lens rejected the API token. Check the token in Settings → Delivery Lens.', 'DELIVERY_LENS_AUTH');
  }
  if (res.status === 429) {
    throw providerError(providerMessage || 'Delivery Lens rate limit reached. Please wait a moment and try again.', 'DELIVERY_LENS_RATE_LIMIT');
  }
  if (!res.ok || body.success === false) {
    throw providerError(
      providerMessage ? `Delivery Lens: ${providerMessage.slice(0, 300)}` : `Delivery Lens returned an error (HTTP ${res.status}).`,
      'DELIVERY_LENS_ERROR',
    );
  }
  if (!body.data || typeof body.data !== 'object') {
    throw providerError('Delivery Lens returned an unexpected response.', 'DELIVERY_LENS_ERROR');
  }
  const raw = obj(body.data);
  return { raw, result: normalizeDeliveryLensData(raw) };
}

/** Settings → "Test connection". Does not touch any customer. */
export async function testDeliveryLens(phone: string, actor: ActorContext) {
  const { result } = await lookupPhone(phone);
  await writeAudit(prisma, actor, {
    action: 'TEST',
    entity: 'Settings',
    summary: `Tested the Delivery Lens connection with ${result.phone || phone}`,
  });
  return result;
}

/* ───────────────────────── Customer risk checks ───────────────────────── */

type RiskCheckRow = RiskCheck & { checkedBy?: { id: string; name: string } | null };

function riskCheckDto(c: RiskCheckRow) {
  return {
    id: c.id,
    phone: c.phone,
    provider: c.provider,
    risk: c.risk,
    total: c.total,
    success: c.success,
    cancel: c.cancel,
    successRate: c.successRate,
    fraudCount: c.fraudCount,
    checkedBy: c.checkedBy ? { id: c.checkedBy.id, name: c.checkedBy.name } : null,
    createdAt: c.createdAt.toISOString(),
  };
}

/** Value written to Customer.riskCheck: the provider's risk level, or "NO DATA" when it returned none. */
const riskLabel = (r: DeliveryLensResult) => r.risk || 'NO DATA';

export async function runCustomerRiskCheck(customerRef: string, actor: ActorContext) {
  const customer = await prisma.customer.findUnique({ where: { id: customerRef } });
  if (!customer) throw notFound('Customer not found');
  const { raw, result } = await lookupPhone(customer.phone);
  const risk = riskLabel(result);

  const { check, updated } = await prisma.$transaction(async (tx) => {
    const check = await tx.riskCheck.create({
      data: {
        customerId: customer.id,
        phone: customer.phone,
        risk,
        total: result.total,
        success: result.success,
        cancel: result.cancel,
        successRate: result.successRate,
        fraudCount: result.fraudCount,
        result: raw as Prisma.InputJsonObject,
        checkedById: actor.userId ?? null,
      },
      include: { checkedBy: { select: { id: true, name: true } } },
    });
    const updated = await tx.customer.update({
      where: { id: customer.id },
      data: { riskCheck: risk, riskCheckedAt: check.createdAt, riskSuccessRate: result.successRate, riskFraudCount: result.fraudCount },
    });
    await writeAudit(tx, actor, {
      action: 'RISK_CHECK',
      entity: 'Customer',
      entityId: customer.id,
      customerId: customer.id,
      summary: `Delivery Lens check for ${customer.customerId}: ${risk} — ${result.success}/${result.total} delivered (${result.successRate}%), ${result.fraudCount} fraud report${result.fraudCount === 1 ? '' : 's'}`,
      changes: customer.riskCheck !== risk ? { riskCheck: { from: customer.riskCheck, to: risk } } : undefined,
    });
    return { check, updated };
  });

  return { customer: customerDto(updated), check: { ...riskCheckDto(check), result } };
}

/** The selected (default: latest) check with its full result, plus the customer's check history. */
export async function getCustomerRiskChecks(customerRef: string, checkId?: string) {
  const customer = await prisma.customer.findUnique({ where: { id: customerRef }, select: { id: true } });
  if (!customer) throw notFound('Customer not found');
  const include = { checkedBy: { select: { id: true, name: true } } } as const;
  const [history, selected] = await Promise.all([
    prisma.riskCheck.findMany({
      where: { customerId: customer.id },
      orderBy: { createdAt: 'desc' },
      take: 20,
      include,
    }),
    checkId
      ? prisma.riskCheck.findFirst({ where: { id: checkId, customerId: customer.id }, include })
      : prisma.riskCheck.findFirst({ where: { customerId: customer.id }, orderBy: { createdAt: 'desc' }, include }),
  ]);
  if (checkId && !selected) throw notFound('Risk check not found');
  return {
    check: selected ? { ...riskCheckDto(selected), result: normalizeDeliveryLensData(selected.result) } : null,
    history: history.map(riskCheckDto),
  };
}
