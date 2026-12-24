'use client';

import * as React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-toastify';
import { Eye, EyeOff, KeyRound, Loader2, PlugZap, Save, ScanSearch, Trash2 } from 'lucide-react';
import { settingsService } from '@/services/modules';
import { errorMessage } from '@/services/api-client';
import { formatDateTime, formatNumber } from '@/lib/format';
import { normalizePhone, PHONE_HINT } from '@/lib/phone';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { FormField } from '@/components/shared/form-field';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { RiskBadge } from '@/components/shared/badges';
import type { DeliveryLensResult, DeliveryLensSettings } from '@/types/api';

const KEY = ['settings', 'delivery-lens'] as const;
const EXAMPLE_PHONE = '01712345678';

/** Settings → Delivery Lens: API URL, encrypted API token and a connection test. */
export function DeliveryLensCard() {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: KEY, queryFn: () => settingsService.deliveryLens().then((r) => r.data) });
  const saved = query.data;

  const [url, setUrl] = React.useState('');
  const [token, setToken] = React.useState('');
  const [replacing, setReplacing] = React.useState(false);
  const [showToken, setShowToken] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [confirmRemove, setConfirmRemove] = React.useState(false);
  const [testPhone, setTestPhone] = React.useState(EXAMPLE_PHONE);
  const [testing, setTesting] = React.useState(false);
  const [testResult, setTestResult] = React.useState<DeliveryLensResult | null>(null);

  React.useEffect(() => {
    if (saved) setUrl(saved.url);
  }, [saved]);

  const editingToken = !saved?.tokenConfigured || replacing;
  const urlError = url.trim() && !/^https:\/\/\S+$/i.test(url.trim()) ? 'The API URL must start with https://' : undefined;
  const dirty = Boolean(saved && (url.trim() !== saved.url || token.trim()));

  const applySaved = (data: DeliveryLensSettings) => {
    queryClient.setQueryData(KEY, data);
    void queryClient.invalidateQueries({ queryKey: ['settings'], exact: true });
    setToken('');
    setReplacing(false);
    setShowToken(false);
  };

  const save = async () => {
    if (!saved || urlError) return;
    setSaving(true);
    try {
      const body: { url?: string; token?: string } = {};
      if (url.trim() !== saved.url) body.url = url.trim();
      if (token.trim()) body.token = token.trim();
      const res = await settingsService.updateDeliveryLens(body);
      applySaved(res.data);
      toast.success(res.message ?? 'Delivery Lens connection saved');
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const removeToken = async () => {
    try {
      const res = await settingsService.updateDeliveryLens({ clearToken: true });
      applySaved(res.data);
      setTestResult(null);
      toast.success('Delivery Lens API token removed');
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
    setTestResult(null);
    try {
      const res = await settingsService.testDeliveryLens(testPhone);
      setTestResult(res.data);
      toast.success(res.message ?? 'Delivery Lens connection works');
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setTesting(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ScanSearch className="text-muted-foreground size-4" /> Delivery Lens
        </CardTitle>
        <CardDescription>Courier delivery history and fraud reports for a phone number. Powers the ▶ Risk Check button on customers.</CardDescription>
        <CardAction>{saved && (saved.tokenConfigured ? <Badge variant="success">Connected</Badge> : <Badge variant="muted">Not connected</Badge>)}</CardAction>
      </CardHeader>
      <CardContent className="space-y-4">
        {query.isLoading || !saved ? (
          <Skeleton className="h-32 w-full" />
        ) : (
          <>
            <FormField label="API URL" htmlFor="dl-url" required error={urlError} hint={`Default: ${saved.defaultUrl}`}>
              <Input id="dl-url" value={url} onChange={(e) => setUrl(e.target.value)} className="font-mono text-xs" aria-invalid={!!urlError} spellCheck={false} />
            </FormField>

            <FormField
              label="API token"
              htmlFor="dl-token"
              required
              hint={
                saved.tokenUnreadable
                  ? 'The saved token can no longer be read (the server secret changed). Enter it again.'
                  : 'Sent as the x-api-token header. Stored encrypted on the server and never shown again after saving.'
              }
            >
              {editingToken ? (
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Input
                      id="dl-token"
                      type={showToken ? 'text' : 'password'}
                      value={token}
                      onChange={(e) => setToken(e.target.value)}
                      placeholder="ttc_…"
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

            <div className="flex justify-end">
              <Button type="button" onClick={() => void save()} disabled={!dirty || saving || Boolean(urlError)}>
                {saving ? <Loader2 className="animate-spin" /> : <Save />} Save connection
              </Button>
            </div>

            <Separator />

            <div className="space-y-3">
              <FormField label="Test connection" htmlFor="dl-test-phone" hint="Looks up one phone number with the saved token. No customer is changed.">
                <div className="flex gap-2">
                  <Input id="dl-test-phone" value={testPhone} onChange={(e) => setTestPhone(e.target.value)} inputMode="tel" className="max-w-52 font-mono" />
                  <Button type="button" variant="outline" onClick={() => void test()} disabled={testing || !saved.tokenConfigured || dirty}>
                    {testing ? <Loader2 className="animate-spin" /> : <PlugZap />} Test
                  </Button>
                </div>
              </FormField>
              {dirty && saved.tokenConfigured && <p className="text-muted-foreground text-xs">Save your changes before testing.</p>}
              {testResult && (
                <div className="bg-muted/40 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border p-3 text-sm">
                  <span className="flex items-center gap-2">
                    Risk <RiskBadge value={testResult.risk || 'NO DATA'} />
                  </span>
                  <span>
                    <span className="tabular font-semibold">{formatNumber(testResult.total)}</span> parcels
                  </span>
                  <span className="text-success">
                    <span className="tabular font-semibold">{formatNumber(testResult.success)}</span> delivered
                  </span>
                  <span className="text-destructive">
                    <span className="tabular font-semibold">{formatNumber(testResult.cancel)}</span> cancelled
                  </span>
                  <span>
                    <span className="tabular font-semibold">{testResult.successRate}%</span> success
                  </span>
                  <span>
                    <span className="tabular font-semibold">{testResult.couriers.length}</span> couriers
                  </span>
                </div>
              )}
            </div>
          </>
        )}
      </CardContent>
      <ConfirmDialog
        open={confirmRemove}
        onOpenChange={setConfirmRemove}
        destructive
        title="Remove the Delivery Lens token?"
        description="Risk checks will stop working until a new token is saved. Saved check results are kept."
        confirmLabel="Remove token"
        onConfirm={removeToken}
      />
    </Card>
  );
}
