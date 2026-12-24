'use client';

import * as React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-toastify';
import { Eye, EyeOff, ExternalLink, KeyRound, Loader2, MessageCircle, Plus, Save, Send, Star, Trash2 } from 'lucide-react';
import { settingsService } from '@/services/modules';
import { errorMessage } from '@/services/api-client';
import { ME_QUERY_KEY } from '@/providers/auth-provider';
import { formatDateTime } from '@/lib/format';
import { normalizePhone, PHONE_HINT } from '@/lib/phone';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Hint } from '@/components/ui/tooltip';
import { FormField, FormGrid } from '@/components/shared/form-field';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import type { WhatsAppProvider, WhatsAppSettings, WhatsAppTemplate } from '@/types/api';

const KEY = ['settings', 'whatsapp'] as const;
const EXAMPLE_PHONE = '01712345678';
const MAX_BODY = 4096;

/** Placeholders the server fills in; kept in step with WHATSAPP_VARIABLES on the backend. */
const VARIABLES: { key: string; label: string }[] = [
  { key: 'name', label: 'Customer name' },
  { key: 'customerId', label: 'Customer ID' },
  { key: 'phone', label: 'Phone number' },
  { key: 'address', label: 'Address' },
  { key: 'district', label: 'District' },
  { key: 'totalOrders', label: 'Total orders' },
  { key: 'totalPaid', label: 'Total paid' },
  { key: 'lastOrderDate', label: 'Last order date' },
  { key: 'organization', label: 'Organization name' },
];

const sameTemplates = (a: WhatsAppTemplate[], b: WhatsAppTemplate[]) => JSON.stringify(a) === JSON.stringify(b);

/** Settings → WhatsApp: provider, Cloud API credentials, message templates and a test send. */
export function WhatsAppCard() {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: KEY, queryFn: () => settingsService.whatsapp().then((r) => r.data) });
  const saved = query.data;

  const [enabled, setEnabled] = React.useState(false);
  const [provider, setProvider] = React.useState<WhatsAppProvider>('link');
  const [countryCode, setCountryCode] = React.useState('');
  const [apiVersion, setApiVersion] = React.useState('');
  const [phoneNumberId, setPhoneNumberId] = React.useState('');
  const [token, setToken] = React.useState('');
  const [replacing, setReplacing] = React.useState(false);
  const [showToken, setShowToken] = React.useState(false);
  const [templates, setTemplates] = React.useState<WhatsAppTemplate[]>([]);
  const [saving, setSaving] = React.useState(false);
  const [confirmRemove, setConfirmRemove] = React.useState(false);
  const [testPhone, setTestPhone] = React.useState(EXAMPLE_PHONE);
  const [testing, setTesting] = React.useState(false);

  React.useEffect(() => {
    if (!saved) return;
    setEnabled(saved.enabled);
    setProvider(saved.provider);
    setCountryCode(saved.countryCode);
    setApiVersion(saved.apiVersion);
    setPhoneNumberId(saved.phoneNumberId);
    setTemplates(saved.templates);
  }, [saved]);

  const editingToken = !saved?.tokenConfigured || replacing;
  const countryError = countryCode.trim() && !/^\d{1,4}$/.test(countryCode.trim()) ? 'Country code must be 1–4 digits, e.g. 880' : undefined;
  const versionError = apiVersion.trim() && !/^v\d+\.\d+$/.test(apiVersion.trim()) ? 'Looks like v21.0' : undefined;
  const idError = phoneNumberId.trim() && !/^\d+$/.test(phoneNumberId.trim()) ? 'The phone number ID from Meta is numeric' : undefined;
  const templateError = templates.find((t) => !t.name.trim() || !t.body.trim() || t.body.length > MAX_BODY)
    ? 'Every template needs a name and a message of at most 4,096 characters.'
    : undefined;
  const anyError = countryError ?? versionError ?? idError ?? templateError;

  const dirty = Boolean(
    saved &&
      (enabled !== saved.enabled ||
        provider !== saved.provider ||
        countryCode.trim() !== saved.countryCode ||
        apiVersion.trim() !== saved.apiVersion ||
        phoneNumberId.trim() !== saved.phoneNumberId ||
        token.trim() ||
        !sameTemplates(templates, saved.templates)),
  );

  const applySaved = (data: WhatsAppSettings) => {
    queryClient.setQueryData(KEY, data);
    void queryClient.invalidateQueries({ queryKey: ['settings'], exact: true });
    // The Send buttons across the app read `whatsappEnabled` from the session.
    void queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY });
    setToken('');
    setReplacing(false);
    setShowToken(false);
  };

  const save = async () => {
    if (!saved || anyError) return;
    setSaving(true);
    try {
      const body: Record<string, unknown> = {};
      if (enabled !== saved.enabled) body.enabled = enabled;
      if (provider !== saved.provider) body.provider = provider;
      if (countryCode.trim() !== saved.countryCode) body.countryCode = countryCode.trim();
      if (apiVersion.trim() !== saved.apiVersion) body.apiVersion = apiVersion.trim();
      if (phoneNumberId.trim() !== saved.phoneNumberId) body.phoneNumberId = phoneNumberId.trim();
      if (token.trim()) body.accessToken = token.trim();
      if (!sameTemplates(templates, saved.templates)) {
        body.templates = templates.map((t) => ({ id: t.id, name: t.name.trim(), body: t.body, metaName: t.metaName.trim(), isDefault: t.isDefault }));
      }
      const res = await settingsService.updateWhatsapp(body);
      applySaved(res.data);
      toast.success(res.message ?? 'WhatsApp settings saved');
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const removeToken = async () => {
    try {
      const res = await settingsService.updateWhatsapp({ clearAccessToken: true });
      applySaved(res.data);
      toast.success('WhatsApp access token removed');
    } catch (e) {
      toast.error(errorMessage(e));
      throw e;
    }
  };

  const test = async () => {
    if (!normalizePhone(testPhone)) {
      toast.error(PHONE_HINT);
      return;
    }
    setTesting(true);
    try {
      const res = await settingsService.testWhatsapp({ phone: testPhone });
      if (res.data.provider === 'link' && res.data.link) {
        window.open(res.data.link, '_blank', 'noopener,noreferrer');
        toast.success('WhatsApp opened with the test message');
      } else {
        toast.success(res.message ?? 'Test message sent');
      }
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setTesting(false);
    }
  };

  /* ── template helpers ── */
  const patchTemplate = (index: number, patch: Partial<WhatsAppTemplate>) =>
    setTemplates((list) => list.map((t, i) => (i === index ? { ...t, ...patch } : t)));

  const makeDefault = (index: number) => setTemplates((list) => list.map((t, i) => ({ ...t, isDefault: i === index })));

  const addTemplate = () =>
    setTemplates((list) => [...list, { id: '', name: `Template ${list.length + 1}`, body: '', metaName: '', isDefault: list.length === 0 }]);

  const removeTemplate = (index: number) =>
    setTemplates((list) => {
      const next = list.filter((_, i) => i !== index);
      // Something must stay the default so the Send dialog always opens on a message.
      if (next.length && !next.some((t) => t.isDefault)) next[0] = { ...next[0], isDefault: true };
      return next;
    });

  const statusBadge = !saved ? null : !saved.enabled ? (
    <Badge variant="muted">Off</Badge>
  ) : saved.ready ? (
    <Badge variant="success">{saved.provider === 'cloud' ? 'Cloud API' : 'Click to chat'}</Badge>
  ) : (
    <Badge variant="warning">Needs setup</Badge>
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <MessageCircle className="size-4 text-[#25D366]" /> WhatsApp
        </CardTitle>
        <CardDescription>Message customers from the MVP and Customer lists and from a customer’s profile.</CardDescription>
        <CardAction>{statusBadge}</CardAction>
      </CardHeader>

      <CardContent className="space-y-4">
        {query.isLoading || !saved ? (
          <Skeleton className="h-64 w-full" />
        ) : (
          <>
            <div className="bg-muted/40 flex items-start justify-between gap-4 rounded-lg border p-3">
              <div>
                <p className="text-sm font-medium">Enable WhatsApp messaging</p>
                <p className="text-muted-foreground text-xs">Shows the Send Message column and the WhatsApp button on customer profiles.</p>
              </div>
              <Switch checked={enabled} onCheckedChange={setEnabled} aria-label="Enable WhatsApp messaging" />
            </div>

            <FormGrid>
              <FormField label="How messages are sent" htmlFor="wa-provider">
                <Select value={provider} onValueChange={(v) => setProvider(v as WhatsAppProvider)}>
                  <SelectTrigger id="wa-provider" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="link">Click to chat — opens WhatsApp</SelectItem>
                    <SelectItem value="cloud">Cloud API — the server sends</SelectItem>
                  </SelectContent>
                </Select>
              </FormField>
              <FormField label="Country code" htmlFor="wa-country" required error={countryError} hint="Bangladesh is 880.">
                <Input
                  id="wa-country"
                  value={countryCode}
                  onChange={(e) => setCountryCode(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  inputMode="numeric"
                  className="font-mono tabular max-w-28"
                  aria-invalid={!!countryError}
                />
              </FormField>
            </FormGrid>

            <p className="text-muted-foreground text-xs">
              {provider === 'link'
                ? 'Click to chat opens WhatsApp Web or Desktop with the message already written, and the agent presses send. Nothing is sent by the server, and no Meta account is needed.'
                : 'The server sends each message through Meta’s Cloud API. Meta only allows free text within 24 hours of the customer’s last reply — outside that window an approved template name is required.'}
            </p>

            {provider === 'cloud' && (
              <div className="space-y-4 rounded-lg border p-3">
                <FormGrid>
                  <FormField label="Phone number ID" htmlFor="wa-phone-id" required error={idError} hint="From Meta → WhatsApp → API setup.">
                    <Input
                      id="wa-phone-id"
                      value={phoneNumberId}
                      onChange={(e) => setPhoneNumberId(e.target.value.trim())}
                      className="font-mono text-xs"
                      placeholder="123456789012345"
                      aria-invalid={!!idError}
                      spellCheck={false}
                    />
                  </FormField>
                  <FormField label="Graph API version" htmlFor="wa-version" required error={versionError} hint={`Default: ${saved.defaults.apiVersion}`}>
                    <Input
                      id="wa-version"
                      value={apiVersion}
                      onChange={(e) => setApiVersion(e.target.value.trim())}
                      className="font-mono text-xs max-w-32"
                      aria-invalid={!!versionError}
                      spellCheck={false}
                    />
                  </FormField>
                </FormGrid>

                <FormField
                  label="Access token"
                  htmlFor="wa-token"
                  required
                  hint={
                    saved.tokenUnreadable
                      ? 'The saved token can no longer be read (the server secret changed). Enter it again.'
                      : 'A permanent System User token. Stored encrypted on the server and never shown again after saving.'
                  }
                >
                  {editingToken ? (
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <Input
                          id="wa-token"
                          type={showToken ? 'text' : 'password'}
                          value={token}
                          onChange={(e) => setToken(e.target.value)}
                          placeholder="EAAG…"
                          autoComplete="off"
                          spellCheck={false}
                          className="pr-9 font-mono text-xs"
                        />
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          className="absolute top-1/2 right-1 -translate-y-1/2"
                          onClick={() => setShowToken((v) => !v)}
                          aria-label={showToken ? 'Hide token' : 'Show token'}
                        >
                          {showToken ? <EyeOff /> : <Eye />}
                        </Button>
                      </div>
                      {replacing && (
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => {
                            setReplacing(false);
                            setToken('');
                          }}
                        >
                          Cancel
                        </Button>
                      )}
                    </div>
                  ) : (
                    <div className="bg-muted/40 flex flex-wrap items-center gap-2 rounded-md border px-3 py-2">
                      <KeyRound className="text-muted-foreground size-4" />
                      <span className="font-mono text-sm">{saved.tokenPreview}</span>
                      {saved.tokenUpdatedAt && <span className="text-muted-foreground text-xs">saved {formatDateTime(saved.tokenUpdatedAt)}</span>}
                      <span className="ml-auto flex gap-1">
                        <Button type="button" variant="outline" size="xs" onClick={() => setReplacing(true)}>
                          Replace
                        </Button>
                        <Button type="button" variant="ghost" size="xs" className="text-destructive" onClick={() => setConfirmRemove(true)}>
                          <Trash2 /> Remove
                        </Button>
                      </span>
                    </div>
                  )}
                </FormField>
              </div>
            )}

            <Separator />

            {/* ── Message templates ── */}
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-medium">Message templates</p>
                  <p className="text-muted-foreground text-xs">
                    The agent picks one in the Send dialog. Placeholders like <code className="font-mono">{'{{name}}'}</code> are filled in per customer.
                  </p>
                </div>
                <Button type="button" variant="outline" size="sm" onClick={addTemplate}>
                  <Plus /> Add
                </Button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {VARIABLES.map((v) => (
                  <Hint key={v.key} label={v.label}>
                    <code className="bg-muted text-muted-foreground rounded px-1.5 py-0.5 font-mono text-[11px]">{`{{${v.key}}}`}</code>
                  </Hint>
                ))}
              </div>

              {templates.length === 0 ? (
                <p className="text-muted-foreground rounded-md border border-dashed p-4 text-center text-sm">
                  No templates. Agents can still type a message by hand in the Send dialog.
                </p>
              ) : (
                <div className="space-y-3">
                  {templates.map((t, i) => (
                    <TemplateRow
                      key={`${t.id}-${i}`}
                      template={t}
                      cloud={provider === 'cloud'}
                      onChange={(patch) => patchTemplate(i, patch)}
                      onMakeDefault={() => makeDefault(i)}
                      onRemove={() => removeTemplate(i)}
                    />
                  ))}
                </div>
              )}
              {templateError && <p className="text-destructive text-xs">{templateError}</p>}
            </div>

            <div className="flex items-center justify-end gap-2">
              {dirty && <span className="text-muted-foreground mr-auto text-xs">Unsaved changes</span>}
              <Button type="button" variant="outline" disabled={!dirty || saving} onClick={() => saved && applyFrom(saved)}>
                Discard
              </Button>
              <Button type="button" onClick={() => void save()} disabled={!dirty || saving || Boolean(anyError)}>
                {saving ? <Loader2 className="animate-spin" /> : <Save />} Save WhatsApp settings
              </Button>
            </div>

            <Separator />

            <FormField
              label="Send a test message"
              htmlFor="wa-test-phone"
              hint={provider === 'link' ? 'Opens WhatsApp with a test message. No customer is changed.' : 'Sends a real message through the Cloud API.'}
            >
              <div className="flex gap-2">
                <Input id="wa-test-phone" value={testPhone} onChange={(e) => setTestPhone(e.target.value)} inputMode="tel" className="max-w-52 font-mono" />
                <Button type="button" variant="outline" onClick={() => void test()} disabled={testing || dirty || !saved.enabled}>
                  {testing ? <Loader2 className="animate-spin" /> : provider === 'cloud' ? <Send /> : <ExternalLink />} Test
                </Button>
              </div>
            </FormField>
            {dirty && <p className="text-muted-foreground text-xs">Save your changes before testing.</p>}
          </>
        )}
      </CardContent>

      <ConfirmDialog
        open={confirmRemove}
        onOpenChange={setConfirmRemove}
        destructive
        title="Remove the WhatsApp access token?"
        description="Cloud API sending will stop until a new token is saved. Templates and settings are kept."
        confirmLabel="Remove token"
        onConfirm={removeToken}
      />
    </Card>
  );

  function applyFrom(data: WhatsAppSettings) {
    setEnabled(data.enabled);
    setProvider(data.provider);
    setCountryCode(data.countryCode);
    setApiVersion(data.apiVersion);
    setPhoneNumberId(data.phoneNumberId);
    setTemplates(data.templates);
    setToken('');
    setReplacing(false);
  }
}

/** One editable template: name, optional Meta template name, body, default marker and delete. */
function TemplateRow({
  template,
  cloud,
  onChange,
  onMakeDefault,
  onRemove,
}: {
  template: WhatsAppTemplate;
  cloud: boolean;
  onChange: (patch: Partial<WhatsAppTemplate>) => void;
  onMakeDefault: () => void;
  onRemove: () => void;
}) {
  const tooLong = template.body.length > MAX_BODY;
  return (
    <div className={cn('space-y-3 rounded-lg border p-3', template.isDefault && 'border-primary/40 bg-primary/[0.03]')}>
      <div className="flex flex-wrap items-end gap-2">
        <FormField label="Name" className="min-w-40 flex-1">
          <Input value={template.name} onChange={(e) => onChange({ name: e.target.value })} placeholder="Order follow-up" />
        </FormField>
        {cloud && (
          <FormField label="Meta template name" className="min-w-44 flex-1" hint="Only needed outside the 24-hour window.">
            <Input
              value={template.metaName}
              onChange={(e) => onChange({ metaName: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '') })}
              placeholder="order_followup"
              className="font-mono text-xs"
              spellCheck={false}
            />
          </FormField>
        )}
        <div className="flex gap-1 pb-0.5">
          {template.isDefault ? (
            <Badge variant="info" className="h-8 gap-1 px-2">
              <Star className="size-3 fill-current" /> Default
            </Badge>
          ) : (
            <Button type="button" variant="outline" size="sm" onClick={onMakeDefault}>
              <Star /> Make default
            </Button>
          )}
          <Button type="button" variant="ghost" size="icon-sm" className="text-destructive" onClick={onRemove} aria-label={`Delete ${template.name}`}>
            <Trash2 />
          </Button>
        </div>
      </div>

      <FormField
        label="Message"
        hint={
          <span className="flex justify-between gap-2">
            <span>Use the placeholders above anywhere in the text.</span>
            <span className={cn('tabular', tooLong && 'text-destructive font-medium')}>
              {template.body.length.toLocaleString()}/{MAX_BODY.toLocaleString()}
            </span>
          </span>
        }
      >
        <Textarea value={template.body} onChange={(e) => onChange({ body: e.target.value })} rows={5} className="text-sm" aria-invalid={tooLong} />
      </FormField>
    </div>
  );
}
