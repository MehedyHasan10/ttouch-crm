import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { DEFAULT_SETTINGS, SETTING_KEYS, WHATSAPP_DEFAULTS, WHATSAPP_KEYS } from '../config/constants';
import type { ActorContext } from '../types';
import type { WhatsAppSendInput, WhatsAppTestInput, WhatsAppUpdateInput } from '../validators/whatsapp.validator';
import { AppError, badRequest, notFound } from '../utils/http-error';
import { decryptSecret, encryptSecret, maskSecret } from '../utils/secret-box';
import { normalizePhone } from '../utils/phone';
import { formatDate } from '../utils/date';
import { moneyString } from '../utils/money';
import { writeAudit } from './audit.service';

/*
 * WhatsApp messaging for customers. Two providers share one set of templates:
 *
 *   link  — the server renders the message and returns a wa.me URL; the browser opens
 *           WhatsApp Web/Desktop with it pre-filled and the agent presses send. Nothing
 *           leaves the server, so no Meta account or approval is needed.
 *   cloud — the server posts the message to the WhatsApp Cloud API itself. The access
 *           token never leaves the server; the browser only sees a masked preview.
 *
 * Meta only allows free-text ("session") messages inside the 24-hour window that starts
 * with the customer's last reply. Outside it, a Meta-approved template must be used, which
 * is what a template's `metaName` is for.
 */

const TIMEOUT_MS = 20_000;
const MAX_BODY = 4096;

/* ───────────────────────── Settings ───────────────────────── */

export interface WhatsAppTemplate {
  id: string;
  name: string;
  body: string;
  /** Cloud API only: the Meta-approved template name used outside the 24-hour window. */
  metaName: string;
  isDefault: boolean;
}

interface WhatsAppConfig {
  enabled: boolean;
  provider: 'link' | 'cloud';
  countryCode: string;
  apiVersion: string;
  phoneNumberId: string;
  templates: WhatsAppTemplate[];
  accessToken: string | null;
  /** A token is saved but cannot be decrypted (JWT_SECRET changed); it must be entered again. */
  tokenUnreadable: boolean;
}

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const bool = (v: unknown) => v === true;

/** Tolerant of hand-edited or older rows: anything unusable falls back to the packaged defaults. */
function parseTemplates(value: unknown): WhatsAppTemplate[] {
  if (!Array.isArray(value)) return WHATSAPP_DEFAULTS.templates.map((t) => ({ ...t }));
  const list = value
    .filter((t): t is Record<string, unknown> => Boolean(t) && typeof t === 'object' && !Array.isArray(t))
    .map((t) => ({
      id: str(t.id).trim(),
      name: str(t.name).trim(),
      body: str(t.body).slice(0, MAX_BODY),
      metaName: str(t.metaName).trim(),
      isDefault: bool(t.isDefault),
    }))
    .filter((t) => t.id && t.name);
  // Exactly one default, so the Send dialog always opens on something.
  const defaultAt = list.findIndex((t) => t.isDefault);
  return list.map((t, i) => ({ ...t, isDefault: i === (defaultAt === -1 ? 0 : defaultAt) }));
}

// Settings change rarely but are read on every `me` call; a short cache avoids a query per page load.
const CACHE_MS = 10_000;
let cache: { value: WhatsAppConfig; at: number } | null = null;

export function clearWhatsAppCache() {
  cache = null;
}

async function getConfig(): Promise<WhatsAppConfig> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.value;
  const rows = await prisma.setting.findMany({ where: { key: { in: Object.values(WHATSAPP_KEYS) } } });
  const map = new Map(rows.map((r) => [r.key, r.value]));
  const text = (key: string, fallback: string) => {
    const v = map.get(key);
    return typeof v === 'string' && v ? v : fallback;
  };
  const stored = map.get(WHATSAPP_KEYS.accessToken);
  const accessToken = typeof stored === 'string' && stored ? decryptSecret(stored) : null;
  const provider = text(WHATSAPP_KEYS.provider, WHATSAPP_DEFAULTS.provider);
  const value: WhatsAppConfig = {
    enabled: map.has(WHATSAPP_KEYS.enabled) ? map.get(WHATSAPP_KEYS.enabled) === true : WHATSAPP_DEFAULTS.enabled,
    provider: provider === 'cloud' ? 'cloud' : 'link',
    countryCode: text(WHATSAPP_KEYS.countryCode, WHATSAPP_DEFAULTS.countryCode),
    apiVersion: text(WHATSAPP_KEYS.apiVersion, WHATSAPP_DEFAULTS.apiVersion),
    phoneNumberId: text(WHATSAPP_KEYS.phoneNumberId, ''),
    templates: map.has(WHATSAPP_KEYS.templates) ? parseTemplates(map.get(WHATSAPP_KEYS.templates)) : parseTemplates(undefined),
    accessToken,
    tokenUnreadable: typeof stored === 'string' && Boolean(stored) && !accessToken,
  };
  cache = { value, at: Date.now() };
  return value;
}

/** True when the Send button can actually do something: link mode always, Cloud API only once connected. */
export async function isWhatsAppConfigured() {
  const c = await getConfig();
  if (!c.enabled) return false;
  return c.provider === 'link' ? true : Boolean(c.accessToken && c.phoneNumberId);
}

export async function getWhatsAppView() {
  const config = await getConfig();
  const updated = await prisma.setting.findUnique({ where: { key: WHATSAPP_KEYS.accessToken }, select: { updatedAt: true } });
  return {
    enabled: config.enabled,
    provider: config.provider,
    countryCode: config.countryCode,
    apiVersion: config.apiVersion,
    phoneNumberId: config.phoneNumberId,
    templates: config.templates,
    tokenConfigured: Boolean(config.accessToken),
    tokenPreview: config.accessToken ? maskSecret(config.accessToken) : '',
    tokenUnreadable: config.tokenUnreadable,
    tokenUpdatedAt: config.accessToken && updated ? updated.updatedAt.toISOString() : null,
    /** The Send button is shown only when this is true. */
    ready: config.enabled && (config.provider === 'link' || Boolean(config.accessToken && config.phoneNumberId)),
    defaults: {
      countryCode: WHATSAPP_DEFAULTS.countryCode,
      apiVersion: WHATSAPP_DEFAULTS.apiVersion,
      templates: WHATSAPP_DEFAULTS.templates,
    },
  };
}

export type WhatsAppView = Awaited<ReturnType<typeof getWhatsAppView>>;

export async function updateWhatsAppSettings(input: WhatsAppUpdateInput, actor: ActorContext) {
  clearWhatsAppCache();
  const before = await getWhatsAppView();
  const entries: [string, Prisma.InputJsonValue][] = [];
  if (input.enabled !== undefined) entries.push([WHATSAPP_KEYS.enabled, input.enabled]);
  if (input.provider !== undefined) entries.push([WHATSAPP_KEYS.provider, input.provider]);
  if (input.countryCode !== undefined) entries.push([WHATSAPP_KEYS.countryCode, input.countryCode]);
  if (input.apiVersion !== undefined) entries.push([WHATSAPP_KEYS.apiVersion, input.apiVersion]);
  if (input.phoneNumberId !== undefined) entries.push([WHATSAPP_KEYS.phoneNumberId, input.phoneNumberId]);
  if (input.templates !== undefined) entries.push([WHATSAPP_KEYS.templates, normalizeIncomingTemplates(input.templates)]);
  if (input.accessToken) entries.push([WHATSAPP_KEYS.accessToken, encryptSecret(input.accessToken)]);
  else if (input.clearAccessToken) entries.push([WHATSAPP_KEYS.accessToken, '']);

  await prisma.$transaction(async (tx) => {
    for (const [key, value] of entries) {
      await tx.setting.upsert({ where: { key }, create: { key, value }, update: { value } });
    }
    const tokenChange = input.accessToken ? 'replaced' : input.clearAccessToken ? 'removed' : undefined;
    const changes: Record<string, { from: unknown; to: unknown }> = {};
    const track = <K extends keyof WhatsAppUpdateInput & keyof WhatsAppView>(key: K) => {
      if (input[key] !== undefined && input[key] !== before[key]) changes[key] = { from: before[key], to: input[key] };
    };
    track('enabled');
    track('provider');
    track('countryCode');
    track('apiVersion');
    track('phoneNumberId');
    if (input.templates !== undefined && before.templates.length !== input.templates.length) {
      changes.templates = { from: `${before.templates.length} templates`, to: `${input.templates.length} templates` };
    }
    // Only the masked preview is audited, never the token itself.
    if (tokenChange) {
      changes.accessToken = { from: before.tokenPreview || '(none)', to: input.accessToken ? maskSecret(input.accessToken) : '(none)' };
    }
    await writeAudit(tx, actor, {
      action: 'UPDATE',
      entity: 'Settings',
      summary: `Updated WhatsApp settings${tokenChange ? ` (access token ${tokenChange})` : ''}`,
      changes,
    });
  });
  clearWhatsAppCache();
  return getWhatsAppView();
}

/** Keeps ids unique and makes sure exactly one template is the default. */
function normalizeIncomingTemplates(templates: WhatsAppUpdateInput['templates']): Prisma.InputJsonValue {
  const seen = new Set<string>();
  const list = (templates ?? []).map((t, i) => {
    let id = t.id?.trim() || slug(t.name) || `template-${i + 1}`;
    while (seen.has(id)) id = `${id}-${i + 1}`;
    seen.add(id);
    return { id, name: t.name.trim(), body: t.body, metaName: (t.metaName ?? '').trim(), isDefault: Boolean(t.isDefault) };
  });
  const defaultAt = list.findIndex((t) => t.isDefault);
  return list.map((t, i) => ({ ...t, isDefault: i === (defaultAt === -1 ? 0 : defaultAt) }));
}

const slug = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);

/* ───────────────────────── Rendering ───────────────────────── */

/** `880` + the local number without its trunk "0" — the digits-only form wa.me and Meta expect. */
export function toInternational(phone: string, countryCode: string): string | null {
  const local = normalizePhone(phone);
  if (!local) return null;
  return `${countryCode.replace(/\D/g, '')}${local.slice(1)}`;
}

/**
 * Replaces `{{placeholder}}` with its value. Unknown placeholders are left as they are
 * so a typo is visible in the preview instead of silently sending an empty phrase.
 */
export function renderTemplate(body: string, vars: Record<string, string>): string {
  return body.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (match, key: string) => (key in vars ? vars[key] : match));
}

interface CustomerRow {
  id: string;
  customerId: string;
  name: string;
  phone: string;
  address: string;
  district: string;
}

/** Order totals for the {{totalOrders}}, {{totalPaid}} and {{lastOrderDate}} placeholders. */
async function orderTotals(customerId: string) {
  const [row] = await prisma.$queryRaw<{ orders: number; paid: string | null; last: Date | null }[]>`
    SELECT COUNT(*)::int AS orders,
           SUM("price" + "dc" - "discount") FILTER (WHERE "agent" NOT ILIKE '%cancel%') AS paid,
           MAX("date") AS last
    FROM "Sale" WHERE "customerId" = ${customerId}`;
  return { orders: row?.orders ?? 0, paid: moneyString(row?.paid ?? 0), last: row?.last ?? null };
}

async function organizationName(): Promise<string> {
  const row = await prisma.setting.findUnique({ where: { key: SETTING_KEYS.organizationName } });
  return typeof row?.value === 'string' && row.value ? row.value : DEFAULT_SETTINGS.organizationName;
}

async function buildVariables(customer: CustomerRow): Promise<Record<string, string>> {
  const [totals, org] = await Promise.all([orderTotals(customer.id), organizationName()]);
  return {
    name: customer.name,
    customerId: customer.customerId,
    phone: customer.phone,
    address: customer.address,
    district: customer.district,
    totalOrders: String(totals.orders),
    totalPaid: totals.paid,
    lastOrderDate: formatDate(totals.last),
    organization: org,
  };
}

/** Settings and the Send dialog both need the rendered message before anything is sent. */
export async function previewMessage(customerRef: string, input: { templateId?: string; body?: string }) {
  const customer = await prisma.customer.findUnique({ where: { id: customerRef } });
  if (!customer) throw notFound('Customer not found');
  const config = await getConfig();
  const vars = await buildVariables(customer);
  const template = pickTemplate(config.templates, input.templateId);
  const body = renderTemplate(input.body ?? template?.body ?? '', vars);
  return { customer, config, template, body, vars };
}

/**
 * Everything the Send dialog needs in one request: the provider, the number the message
 * would go to, and every template already rendered with this customer's values.
 */
export async function getCustomerWhatsApp(customerRef: string) {
  const customer = await prisma.customer.findUnique({ where: { id: customerRef } });
  if (!customer) throw notFound('Customer not found');
  const config = await getConfig();
  const vars = await buildVariables(customer);
  const to = toInternational(customer.phone, config.countryCode);
  return {
    enabled: config.enabled,
    provider: config.provider,
    ready: config.enabled && (config.provider === 'link' || Boolean(config.accessToken && config.phoneNumberId)),
    customerId: customer.customerId,
    name: customer.name,
    phone: customer.phone,
    to,
    templates: config.templates.map((t) => ({
      id: t.id,
      name: t.name,
      metaName: t.metaName,
      isDefault: t.isDefault,
      body: renderTemplate(t.body, vars),
    })),
    variables: vars,
  };
}

function pickTemplate(templates: WhatsAppTemplate[], id?: string) {
  if (id) return templates.find((t) => t.id === id) ?? null;
  return templates.find((t) => t.isDefault) ?? templates[0] ?? null;
}

export const waLink = (intl: string, body: string) => `https://wa.me/${intl}?text=${encodeURIComponent(body)}`;

/* ───────────────────────── Sending ───────────────────────── */

export interface WhatsAppSendResult {
  provider: 'link' | 'cloud';
  phone: string;
  /** International digits the message is addressed to. */
  to: string;
  body: string;
  templateId: string | null;
  templateName: string | null;
  /** link provider: the URL the browser must open. */
  link: string | null;
  /** cloud provider: Meta's message id. */
  messageId: string | null;
}

export async function sendWhatsAppMessage(customerRef: string, input: WhatsAppSendInput, actor: ActorContext): Promise<WhatsAppSendResult> {
  const { customer, config, template, body } = await previewMessage(customerRef, input);
  if (!config.enabled) {
    throw new AppError(409, 'WhatsApp is turned off. An administrator can enable it in Settings → WhatsApp.', 'WHATSAPP_DISABLED');
  }
  if (!body.trim()) throw badRequest('The message is empty. Pick a template or type a message.');

  const to = toInternational(customer.phone, config.countryCode);
  if (!to) throw badRequest(`${customer.customerId} does not have a valid mobile number to message.`);

  const base = {
    provider: config.provider,
    phone: customer.phone,
    to,
    body,
    templateId: template?.id ?? null,
    templateName: template?.name ?? null,
  };

  if (config.provider === 'link') {
    const result: WhatsAppSendResult = { ...base, link: waLink(to, body), messageId: null };
    await audit(customer, result, actor, 'prepared in WhatsApp');
    return result;
  }

  const messageId = await cloudSend(config, to, body, template);
  const result: WhatsAppSendResult = { ...base, link: null, messageId };
  await audit(customer, result, actor, 'sent via the WhatsApp Cloud API');
  return result;
}

async function audit(customer: CustomerRow, result: WhatsAppSendResult, actor: ActorContext, how: string) {
  await writeAudit(prisma, actor, {
    action: 'WHATSAPP_SEND',
    entity: 'Customer',
    entityId: customer.id,
    customerId: customer.id,
    summary: `WhatsApp message to ${customer.customerId} (${customer.phone}) ${how}${result.templateName ? ` — template “${result.templateName}”` : ''}`,
    // The rendered message is kept so the team can see what a customer was told.
    changes: { message: result.body, to: result.to, provider: result.provider, ...(result.messageId ? { messageId: result.messageId } : {}) },
  });
}

const providerError = (message: string, code: string, status = 502) => new AppError(status, message, code);

/** Posts one text message to the WhatsApp Cloud API and returns Meta's message id. */
async function cloudSend(config: WhatsAppConfig, to: string, body: string, template: WhatsAppTemplate | null): Promise<string> {
  if (!config.accessToken) {
    throw new AppError(
      409,
      config.tokenUnreadable
        ? 'The saved WhatsApp access token can no longer be read. An administrator needs to enter it again in Settings.'
        : 'The WhatsApp Cloud API is not connected. An administrator can add the access token in Settings → WhatsApp.',
      'WHATSAPP_NOT_CONFIGURED',
    );
  }
  if (!config.phoneNumberId) {
    throw new AppError(409, 'The WhatsApp phone number ID is missing. An administrator can add it in Settings → WhatsApp.', 'WHATSAPP_NOT_CONFIGURED');
  }

  const url = `https://graph.facebook.com/${config.apiVersion}/${config.phoneNumberId}/messages`;
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.accessToken}` },
      body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'text', text: { preview_url: false, body } }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e) {
    const name = (e as Error)?.name;
    if (name === 'TimeoutError' || name === 'AbortError') {
      throw providerError(`WhatsApp did not respond within ${TIMEOUT_MS / 1000} seconds. Please try again.`, 'WHATSAPP_TIMEOUT', 504);
    }
    throw providerError('Could not reach the WhatsApp Cloud API. Check the server’s internet connection.', 'WHATSAPP_UNREACHABLE');
  }

  const payload = (await res.json().catch(() => null)) as { messages?: { id?: string }[]; error?: { message?: string; code?: number } } | null;
  const providerMessage = payload?.error?.message ?? '';

  if (res.status === 401 || res.status === 403) {
    throw providerError('WhatsApp rejected the access token. Check it in Settings → WhatsApp.', 'WHATSAPP_AUTH');
  }
  if (res.status === 429) {
    throw providerError(providerMessage || 'WhatsApp rate limit reached. Please wait a moment and try again.', 'WHATSAPP_RATE_LIMIT');
  }
  if (!res.ok) {
    // 131047 is Meta's "outside the 24-hour window" error; an approved template is the only way through.
    const hint =
      payload?.error?.code === 131047 && !template?.metaName
        ? ' This customer has not replied in the last 24 hours, so Meta only accepts an approved template — add its name to the template in Settings → WhatsApp.'
        : '';
    throw providerError(
      providerMessage ? `WhatsApp: ${providerMessage.slice(0, 300)}${hint}` : `WhatsApp returned an error (HTTP ${res.status}).`,
      'WHATSAPP_ERROR',
    );
  }

  const id = payload?.messages?.[0]?.id;
  if (!id) throw providerError('WhatsApp accepted the request but returned no message id.', 'WHATSAPP_ERROR');
  return id;
}

/** Settings → "Send a test message". Does not touch any customer. */
export async function testWhatsApp(input: WhatsAppTestInput, actor: ActorContext) {
  const config = await getConfig();
  const to = toInternational(input.phone, config.countryCode);
  if (!to) throw badRequest('Enter a valid Bangladeshi mobile number (01XXXXXXXXX)');

  const org = await organizationName();
  const body = renderTemplate(input.body?.trim() || `This is a test message from ${org}.`, {
    name: 'there',
    customerId: 'CID000000',
    phone: normalizePhone(input.phone) ?? input.phone,
    address: '',
    district: '',
    totalOrders: '0',
    totalPaid: '0.00',
    lastOrderDate: '',
    organization: org,
  });

  if (config.provider === 'link') {
    await writeAudit(prisma, actor, { action: 'TEST', entity: 'Settings', summary: `Built a WhatsApp click-to-chat link for ${to}` });
    return { provider: 'link' as const, to, body, link: waLink(to, body), messageId: null };
  }

  const messageId = await cloudSend(config, to, body, null);
  await writeAudit(prisma, actor, { action: 'TEST', entity: 'Settings', summary: `Sent a WhatsApp test message to ${to}` });
  return { provider: 'cloud' as const, to, body, link: null, messageId };
}
