import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { prisma } from '../../src/config/prisma';
import { clearWhatsAppCache } from '../../src/services/whatsapp.service';
import { ADMIN, EXEC, loginAs, seedBase, type Client } from './helpers';

// A fake Cloud API token for tests only; Meta is mocked, nothing leaves the machine.
const TOKEN = 'EAAGtest0123456789abcdef0123456789abcdef';
const PHONE_NUMBER_ID = '123456789012345';

function mockMeta(status: number, body: unknown) {
  return vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
}

let admin: Client;
let exec: Client;
let customerRef: string;
let noPhoneRef: string;

beforeAll(async () => {
  await seedBase();
  admin = await loginAs(ADMIN);
  exec = await loginAs(EXEC);
  const base = { address: 'Mirpur 10', quantity: 1, district: 'Dhaka' };
  const created = await admin.post('/main-records', {
    ...base,
    date: '2026-12-01',
    invoice: 'WA-1',
    name: 'Karim',
    phone: '01712345678',
    price: 1000,
    dc: 100,
    discount: 50,
  });
  customerRef = created.body.data.customerRef;
  // A cancelled order must not count towards {{totalPaid}}.
  await admin.post('/main-records', { ...base, date: '2026-12-02', invoice: 'WA-2', name: 'Karim', phone: '01712345678', price: 500, agent: 'Cancelled' });
  const other = await admin.post('/customers', { name: 'Salma', phone: '01822222222' });
  noPhoneRef = other.body.data.id;
});

afterEach(() => {
  vi.restoreAllMocks();
  clearWhatsAppCache();
});
afterAll(() => prisma.$disconnect());

describe('WhatsApp settings', () => {
  it('is off until an administrator enables it', async () => {
    const view = await admin.get('/settings/whatsapp');
    expect(view.status).toBe(200);
    expect(view.body.data).toMatchObject({ enabled: false, provider: 'link', countryCode: '880', ready: false });
    // Packaged templates are offered from the start.
    expect(view.body.data.templates.length).toBeGreaterThan(0);
    expect(view.body.data.templates.filter((t: { isDefault: boolean }) => t.isDefault)).toHaveLength(1);

    expect((await admin.get('/settings')).body.data.whatsappConfigured).toBe(false);
    const send = await admin.post(`/customers/${customerRef}/whatsapp`, {});
    expect(send.status).toBe(409);
    expect(send.body.code).toBe('WHATSAPP_DISABLED');
  });

  it('blocks users without settings.manage', async () => {
    expect((await exec.get('/settings/whatsapp')).status).toBe(403);
    expect((await exec.patch('/settings/whatsapp', { enabled: true })).status).toBe(403);
    expect((await exec.post('/settings/whatsapp/test', { phone: '01712345678' })).status).toBe(403);
  });

  it('validates the country code, API version and template names', async () => {
    expect((await admin.patch('/settings/whatsapp', { countryCode: 'abc' })).status).toBe(422);
    expect((await admin.patch('/settings/whatsapp', { apiVersion: '21' })).status).toBe(422);
    expect((await admin.patch('/settings/whatsapp', { phoneNumberId: 'not-numeric' })).status).toBe(422);
    expect((await admin.patch('/settings/whatsapp', { templates: [{ name: 'x', body: 'hi' }] })).status).toBe(422);
    expect((await admin.patch('/settings/whatsapp', { templates: [{ name: 'Valid', body: '' }] })).status).toBe(422);
  });

  it('saves templates, generates ids and keeps exactly one default', async () => {
    const res = await admin.patch('/settings/whatsapp', {
      enabled: true,
      templates: [
        { name: 'Order follow up', body: 'Hi {{name}}, thanks for your {{totalOrders}} orders.' },
        { name: 'Win back', body: 'We miss you {{name}}!', isDefault: true },
        { name: 'Third', body: 'Hello', isDefault: true },
      ],
    });
    expect(res.status).toBe(200);
    const templates = res.body.data.templates as { id: string; isDefault: boolean }[];
    expect(templates.map((t) => t.id)).toEqual(['order-follow-up', 'win-back', 'third']);
    // Two were flagged default; only the first survives as the default.
    expect(templates.filter((t) => t.isDefault)).toHaveLength(1);
    expect(templates[1].isDefault).toBe(true);
    // Click-to-chat needs no credentials, so enabling it is enough to be ready.
    expect(res.body.data.ready).toBe(true);
    expect((await admin.get('/settings')).body.data.whatsappConfigured).toBe(true);
  });
});

describe('Click-to-chat messages', () => {
  beforeAll(async () => {
    await admin.patch('/settings/whatsapp', {
      enabled: true,
      provider: 'link',
      templates: [{ name: 'Follow up', body: 'Hi {{name}} ({{customerId}}), you have {{totalOrders}} orders worth {{totalPaid}}.', isDefault: true }],
    });
  });

  it('renders every template with the customer’s own values', async () => {
    const res = await admin.get(`/customers/${customerRef}/whatsapp`);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ ready: true, provider: 'link', phone: '01712345678', to: '8801712345678' });
    // Two orders exist but the cancelled one is excluded from the paid total (1000 + 100 - 50).
    expect(res.body.data.templates[0].body).toBe('Hi Karim (CID100001), you have 2 orders worth 1050.00.');
  });

  it('returns a wa.me link, sends nothing, and records the message in the audit log', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    const res = await admin.post(`/customers/${customerRef}/whatsapp`, {});
    expect(res.status).toBe(200);
    expect(res.body.data.provider).toBe('link');
    expect(res.body.data.messageId).toBeNull();
    expect(res.body.data.link).toBe(`https://wa.me/8801712345678?text=${encodeURIComponent(res.body.data.body)}`);
    // Click-to-chat never calls out from the server.
    expect(fetchMock).not.toHaveBeenCalled();

    const audit = await prisma.auditLog.findFirst({ where: { action: 'WHATSAPP_SEND' }, orderBy: { createdAt: 'desc' } });
    expect(audit?.customerId).toBe(customerRef);
    expect(JSON.stringify(audit?.changes)).toContain('Hi Karim');
  });

  it('sends an edited message instead of the template when one is given', async () => {
    const res = await admin.post(`/customers/${customerRef}/whatsapp`, { body: 'Custom note for {{name}}' });
    expect(res.status).toBe(200);
    // Placeholders are still filled in for a hand-written message.
    expect(res.body.data.body).toBe('Custom note for Karim');
  });

  it('refuses an empty message and a customer without a usable mobile number', async () => {
    expect((await admin.post(`/customers/${customerRef}/whatsapp`, { body: '   ' })).status).toBe(400);
    await prisma.customer.update({ where: { id: noPhoneRef }, data: { phone: '0000' } });
    const res = await admin.post(`/customers/${noPhoneRef}/whatsapp`, {});
    expect(res.status).toBe(400);
    expect(res.body.message).toContain('valid mobile number');
  });

  it('lets a Customer Care Executive send but hides the settings', async () => {
    expect((await exec.get(`/customers/${customerRef}/whatsapp`)).status).toBe(200);
    expect((await exec.post(`/customers/${customerRef}/whatsapp`, {})).status).toBe(200);
  });
});

describe('WhatsApp Cloud API', () => {
  it('stores the access token encrypted and only ever returns a masked preview', async () => {
    const res = await admin.patch('/settings/whatsapp', { provider: 'cloud', phoneNumberId: PHONE_NUMBER_ID, accessToken: TOKEN });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ provider: 'cloud', tokenConfigured: true, ready: true });
    expect(JSON.stringify(res.body)).not.toContain(TOKEN);

    const stored = await prisma.setting.findUniqueOrThrow({ where: { key: 'whatsapp.accessToken' } });
    expect(String(stored.value)).not.toContain(TOKEN);
    const audits = await prisma.auditLog.findMany({ where: { entity: 'Settings' } });
    expect(JSON.stringify(audits)).not.toContain(TOKEN);
  });

  it('posts the message to Meta with the saved credentials', async () => {
    const fetchMock = mockMeta(200, { messages: [{ id: 'wamid.TEST123' }] });
    const res = await admin.post(`/customers/${customerRef}/whatsapp`, { body: 'Hello {{name}}' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ provider: 'cloud', messageId: 'wamid.TEST123', link: null, body: 'Hello Karim' });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`https://graph.facebook.com/v21.0/${PHONE_NUMBER_ID}/messages`);
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${TOKEN}`);
    expect(JSON.parse(String(init.body))).toMatchObject({ messaging_product: 'whatsapp', to: '8801712345678', text: { body: 'Hello Karim' } });
  });

  it('reports a rejected token without exposing it', async () => {
    mockMeta(401, { error: { message: 'Invalid OAuth access token', code: 190 } });
    const res = await admin.post(`/customers/${customerRef}/whatsapp`, {});
    expect(res.status).toBe(502);
    expect(res.body.code).toBe('WHATSAPP_AUTH');
    expect(JSON.stringify(res.body)).not.toContain(TOKEN);
  });

  it('explains Meta’s 24-hour window when no approved template is set', async () => {
    mockMeta(400, { error: { message: 'Message failed to send', code: 131047 } });
    const res = await admin.post(`/customers/${customerRef}/whatsapp`, {});
    expect(res.status).toBe(502);
    expect(res.body.message).toContain('approved template');
  });

  it('stops sending once the token is removed', async () => {
    const res = await admin.patch('/settings/whatsapp', { clearAccessToken: true });
    expect(res.body.data).toMatchObject({ tokenConfigured: false, ready: false });
    const send = await admin.post(`/customers/${customerRef}/whatsapp`, {});
    expect(send.status).toBe(409);
    expect(send.body.code).toBe('WHATSAPP_NOT_CONFIGURED');
  });
});
