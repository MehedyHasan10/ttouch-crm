import { prisma, type Db } from '../config/prisma';
import { DEFAULT_SETTINGS, SETTING_KEYS } from '../config/constants';
import type { ActorContext } from '../types';
import type { SettingsUpdateInput } from '../validators/admin.validator';
import { writeAudit } from './audit.service';
import { peekNextCustomerNumber } from './customer-id.service';
import { isDeliveryLensConfigured } from './delivery-lens.service';
import { isWhatsAppConfigured } from './whatsapp.service';

export interface AppSettings {
  organizationName: string;
  customerIdPrefix: string;
  customerIdStart: number;
}

// Settings change rarely but are read for every new customer; a short cache avoids a query per row in imports.
const CACHE_MS = 10_000;
let cache: { value: AppSettings; at: number } | null = null;

export function clearSettingsCache() {
  cache = null;
}

export async function getSettings(db: Db = prisma): Promise<AppSettings> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.value;
  const rows = await db.setting.findMany({ where: { key: { in: Object.values(SETTING_KEYS) } } });
  const map = new Map(rows.map((r) => [r.key, r.value]));
  const str = (key: string, fallback: string) => (typeof map.get(key) === 'string' ? (map.get(key) as string) : fallback);
  const num = (key: string, fallback: number) => (typeof map.get(key) === 'number' ? (map.get(key) as number) : fallback);
  const value = {
    organizationName: str(SETTING_KEYS.organizationName, DEFAULT_SETTINGS.organizationName),
    customerIdPrefix: str(SETTING_KEYS.customerIdPrefix, DEFAULT_SETTINGS.customerIdPrefix),
    customerIdStart: num(SETTING_KEYS.customerIdStart, DEFAULT_SETTINGS.customerIdStart),
  };
  cache = { value, at: Date.now() };
  return value;
}

export async function getSettingsView() {
  const settings = await getSettings();
  const [next, deliveryLensConfigured, whatsappConfigured] = await Promise.all([
    peekNextCustomerNumber(settings.customerIdPrefix, settings.customerIdStart),
    isDeliveryLensConfigured(),
    isWhatsAppConfigured(),
  ]);
  return { ...settings, nextCustomerId: `${settings.customerIdPrefix}${next}`, deliveryLensConfigured, whatsappConfigured };
}

export async function updateSettings(input: SettingsUpdateInput, actor: ActorContext) {
  clearSettingsCache();
  const before = await getSettings();
  const entries: [string, string | number][] = [];
  if (input.organizationName !== undefined) entries.push([SETTING_KEYS.organizationName, input.organizationName]);
  if (input.customerIdPrefix !== undefined) entries.push([SETTING_KEYS.customerIdPrefix, input.customerIdPrefix]);
  if (input.customerIdStart !== undefined) entries.push([SETTING_KEYS.customerIdStart, input.customerIdStart]);

  await prisma.$transaction(async (tx) => {
    for (const [key, value] of entries) {
      await tx.setting.upsert({ where: { key }, create: { key, value }, update: { value } });
    }
    await writeAudit(tx, actor, {
      action: 'UPDATE',
      entity: 'Settings',
      summary: 'Updated application settings',
      changes: { before, after: { ...before, ...input } },
    });
  });
  clearSettingsCache();
  return getSettingsView();
}
