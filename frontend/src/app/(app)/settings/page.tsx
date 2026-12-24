'use client';

import * as React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'react-toastify';
import { Activity, Building2, Fingerprint, Info, Loader2, RefreshCw, Save } from 'lucide-react';
import { settingsService } from '@/services/modules';
import { API_BASE, ApiError, errorMessage } from '@/services/api-client';
import { ME_QUERY_KEY, useAuth } from '@/providers/auth-provider';
import { formatDateTime, formatNumber } from '@/lib/format';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { PageHeader } from '@/components/shared/page-header';
import { applyFieldErrors, DetailList, FormField, FormGrid } from '@/components/shared/form-field';
import { NoAccess } from '@/components/admin/no-access';
import { DeliveryLensCard } from '@/components/settings/delivery-lens-card';
import { WhatsAppCard } from '@/components/settings/whatsapp-card';
import type { AppSettings } from '@/types/api';

const APP_VERSION = '1.0.0';
const PREFIX = /^[A-Z][A-Z0-9-]{0,9}$/;

const schema = z.object({
  organizationName: z.string().trim().min(2, 'Organization name must be at least 2 characters').max(100),
  customerIdPrefix: z.string().trim().regex(PREFIX, 'Start with a letter; up to 10 letters, numbers or "-"'),
  customerIdStart: z
    .string()
    .trim()
    .refine((v) => /^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 899999999, 'Whole number from 1 to 899,999,999'),
});

type FormValues = z.infer<typeof schema>;

const toForm = (s: AppSettings): FormValues => ({ organizationName: s.organizationName, customerIdPrefix: s.customerIdPrefix, customerIdStart: String(s.customerIdStart) });

/** Predicts the next Customer ID for unsaved values. `exact` is false when the server-side sequence could push it higher. */
function previewNextId(saved: AppSettings, prefix: string, start: string): { id: string; exact: boolean } | null {
  if (!PREFIX.test(prefix) || !/^\d+$/.test(start) || Number(start) < 1) return null;
  const n = Number(start);
  if (prefix === saved.customerIdPrefix) {
    const serverNext = Number(saved.nextCustomerId.slice(saved.customerIdPrefix.length));
    if (!Number.isFinite(serverNext)) return { id: `${prefix}${n}`, exact: false };
    // When the server's next number is above the saved start, it comes from the sequence itself.
    if (serverNext > saved.customerIdStart) return { id: `${prefix}${Math.max(n, serverNext)}`, exact: true };
    return { id: `${prefix}${n}`, exact: n >= serverNext };
  }
  return { id: `${prefix}${n}`, exact: false };
}

function useApiHealth(enabled: boolean) {
  return useQuery({
    queryKey: ['api-health'],
    queryFn: async () => {
      const started = performance.now();
      const res = await fetch(`${API_BASE}/health`, { cache: 'no-store' });
      const latency = Math.round(performance.now() - started);
      if (!res.ok) throw new Error(`Health check failed (${res.status})`);
      const body = (await res.json()) as { status: string; time: string };
      return { ...body, latency, checkedAt: new Date().toISOString() };
    },
    enabled,
    refetchInterval: 30_000,
    retry: false,
    meta: { silent: true },
  });
}

export default function SettingsPage() {
  const { can } = useAuth();
  const allowed = can('settings.manage');
  const queryClient = useQueryClient();
  const settingsQuery = useQuery({ queryKey: ['settings'], queryFn: () => settingsService.get().then((r) => r.data), enabled: allowed });
  const health = useApiHealth(allowed);
  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: { organizationName: '', customerIdPrefix: '', customerIdStart: '' } });
  const { register, handleSubmit, reset, setError, control, formState } = form;
  const { errors, isSubmitting, isDirty, dirtyFields } = formState;
  const saved = settingsQuery.data;

  React.useEffect(() => {
    if (saved) reset(toForm(saved));
  }, [saved, reset]);

  const [prefix, start] = useWatch({ control, name: ['customerIdPrefix', 'customerIdStart'] });

  if (!allowed) return <NoAccess title="Settings" permission="settings.manage" />;

  const preview = saved ? previewNextId(saved, prefix.trim(), start.trim()) : null;
  const idChanged = Boolean(saved && (prefix.trim() !== saved.customerIdPrefix || start.trim() !== String(saved.customerIdStart)));

  const onSubmit = async (values: FormValues) => {
    const body: Partial<Pick<AppSettings, 'organizationName' | 'customerIdPrefix' | 'customerIdStart'>> = {};
    if (dirtyFields.organizationName) body.organizationName = values.organizationName.trim();
    if (dirtyFields.customerIdPrefix) body.customerIdPrefix = values.customerIdPrefix.trim().toUpperCase();
    if (dirtyFields.customerIdStart) body.customerIdStart = Number(values.customerIdStart);
    if (!Object.keys(body).length) return;
    try {
      const res = await settingsService.update(body);
      queryClient.setQueryData(['settings'], res.data);
      reset(toForm(res.data));
      void queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY });
      toast.success(res.message ?? 'Settings saved');
    } catch (e) {
      if (e instanceof ApiError && e.fieldErrors.length) applyFieldErrors(e.fieldErrors, setError);
      toast.error(errorMessage(e));
    }
  };

  const prefixField = register('customerIdPrefix');

  return (
    <>
      <PageHeader title="Settings" description="Organization details, how new Customer IDs are generated, and the Delivery Lens and WhatsApp connections." />

      <div className="grid items-start gap-4 lg:grid-cols-3">
        <div className="flex flex-col gap-4 lg:col-span-2">
          <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex flex-col gap-4">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Building2 className="text-muted-foreground size-4" /> Organization
                </CardTitle>
                <CardDescription>Shown in the sidebar and on exported files.</CardDescription>
              </CardHeader>
              <CardContent>
                {settingsQuery.isLoading ? (
                  <Skeleton className="h-9 w-full" />
                ) : (
                  <FormField label="Organization name" htmlFor="org-name" required error={errors.organizationName?.message}>
                    <Input id="org-name" aria-invalid={!!errors.organizationName} {...register('organizationName')} />
                  </FormField>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Fingerprint className="text-muted-foreground size-4" /> Customer ID format
                </CardTitle>
                <CardDescription>New customers get a unique ID made of a prefix and a number, e.g. CID100001.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {settingsQuery.isLoading ? (
                  <Skeleton className="h-24 w-full" />
                ) : (
                  <>
                    <FormGrid>
                      <FormField label="Prefix" htmlFor="cid-prefix" required error={errors.customerIdPrefix?.message} hint="Letters, numbers or “-”; must start with a letter.">
                        <Input
                          id="cid-prefix"
                          aria-invalid={!!errors.customerIdPrefix}
                          className="font-mono uppercase"
                          maxLength={10}
                          {...prefixField}
                          onChange={(e) => {
                            e.target.value = e.target.value.toUpperCase().replace(/\s/g, '');
                            void prefixField.onChange(e);
                          }}
                        />
                      </FormField>
                      <FormField label="Starting number" htmlFor="cid-start" required error={errors.customerIdStart?.message} hint="1 – 899,999,999">
                        <Input id="cid-start" inputMode="numeric" aria-invalid={!!errors.customerIdStart} className="font-mono tabular" {...register('customerIdStart')} />
                      </FormField>
                    </FormGrid>

                    <div className="bg-muted/40 grid gap-3 rounded-lg border p-4 sm:grid-cols-2">
                      <div>
                        <p className="text-muted-foreground text-xs">Next Customer ID (saved settings)</p>
                        <p className="font-mono text-lg font-semibold">{saved?.nextCustomerId ?? '—'}</p>
                      </div>
                      <div>
                        <p className="text-muted-foreground text-xs">{idChanged ? 'Next Customer ID after saving' : 'Format preview'}</p>
                        <p className="font-mono text-lg font-semibold">
                          {preview ? (
                            <>
                              {preview.id}
                              {!preview.exact && <span className="text-muted-foreground ml-1.5 font-sans text-xs font-normal">or higher</span>}
                            </>
                          ) : (
                            <span className="text-muted-foreground font-sans text-sm font-normal">Enter a valid prefix and number</span>
                          )}
                        </p>
                      </div>
                    </div>

                    <ul className="text-muted-foreground space-y-1.5 text-sm">
                      <li className="flex gap-2">
                        <Info className="mt-0.5 size-4 shrink-0" />
                        Each prefix keeps its own sequence. Switching back to a prefix you used before continues where it left off.
                      </li>
                      <li className="flex gap-2">
                        <Info className="mt-0.5 size-4 shrink-0" />
                        Numbers only move forward. Lowering the starting number never reuses an ID, and IDs already taken (for example by imported customers) are skipped.
                      </li>
                      <li className="flex gap-2">
                        <Info className="mt-0.5 size-4 shrink-0" />
                        Existing Customer IDs are never changed — only customers created after saving use the new format.
                      </li>
                    </ul>
                  </>
                )}
              </CardContent>
            </Card>

            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" disabled={!isDirty || isSubmitting} onClick={() => saved && reset(toForm(saved))}>
                Discard changes
              </Button>
              <Button type="submit" disabled={!isDirty || isSubmitting}>
                {isSubmitting ? <Loader2 className="animate-spin" /> : <Save />}
                Save settings
              </Button>
            </div>
          </form>

          <DeliveryLensCard />
          <WhatsAppCard />
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Activity className="text-muted-foreground size-4" /> System
            </CardTitle>
            <CardDescription>Read-only status information.</CardDescription>
            <CardAction>
              <Button variant="ghost" size="icon-sm" onClick={() => void health.refetch()} disabled={health.isFetching} aria-label="Check API health">
                <RefreshCw className={health.isFetching ? 'animate-spin' : undefined} />
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent>
            <DetailList
              className="sm:grid-cols-1"
              items={[
                { label: 'Application version', value: <span className="font-mono">{APP_VERSION}</span> },
                {
                  label: 'API status',
                  value: health.isLoading ? (
                    <Skeleton className="h-5 w-24" />
                  ) : !health.isError && health.data?.status === 'ok' ? (
                    <Badge variant="success">Operational</Badge>
                  ) : (
                    <span className="flex flex-col gap-1">
                      <Badge variant="destructive">Unreachable</Badge>
                      <span className="text-muted-foreground text-xs">{health.error ? errorMessage(health.error) : 'The API did not respond.'}</span>
                    </span>
                  ),
                },
                { label: 'Response time', value: health.data ? `${formatNumber(health.data.latency)} ms` : '—' },
                { label: 'Server time', value: health.data ? formatDateTime(health.data.time) : '—' },
                { label: 'Last checked', value: health.data ? formatDateTime(health.data.checkedAt) : '—' },
                { label: 'Currency', value: 'Bangladeshi Taka (৳, BDT)' },
              ]}
            />
          </CardContent>
        </Card>
      </div>
    </>
  );
}
