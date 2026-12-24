'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-toastify';
import { AlertTriangle, ChevronDown, ExternalLink, Loader2, Play, ShieldCheck, Truck } from 'lucide-react';
import { customerService } from '@/services/modules';
import { errorMessage } from '@/services/api-client';
import { useAuth } from '@/providers/auth-provider';
import { formatDateTime, formatNumber, formatRelative, pluralize } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Hint } from '@/components/ui/tooltip';
import { RiskBadge } from '@/components/shared/badges';
import type { CourierStat, Customer, DeliveryLensResult, FraudReport } from '@/types/api';

export type RiskCustomer = Pick<Customer, 'id' | 'customerId' | 'name' | 'phone' | 'riskCheck' | 'riskCheckedAt' | 'riskSuccessRate' | 'riskFraudCount'>;

export const riskCheckKey = (customerId: string, checkId?: string) => ['risk-check', customerId, checkId ?? 'latest'] as const;

/** Runs a Delivery Lens check and refreshes every view that shows the customer's Risk Check. */
export function useRunRiskCheck(customer: RiskCustomer) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => customerService.runRiskCheck(customer.id),
    onSuccess: (res) => {
      const { check } = res.data;
      queryClient.setQueryData(riskCheckKey(customer.id), (old: { history?: unknown[] } | undefined) => ({
        check,
        history: [check, ...(old?.history ?? [])],
      }));
      for (const key of [['customers'], ['customer', customer.id], ['mvp-customers'], ['main-records'], ['filter-options']]) {
        void queryClient.invalidateQueries({ queryKey: key });
      }
      void queryClient.invalidateQueries({ queryKey: ['risk-check', customer.id] });
      const rate = check.total ? ` · ${check.successRate}% delivered of ${formatNumber(check.total)}` : ' · no courier history';
      toast.success(`${customer.customerId}: risk ${check.risk}${rate}`);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
}

function rateTone(rate: number, total: number) {
  if (!total) return 'bg-muted-foreground/40';
  if (rate >= 80) return 'bg-success';
  if (rate >= 50) return 'bg-warning';
  return 'bg-destructive';
}

function RateBar({ rate, total, className }: { rate: number; total: number; className?: string }) {
  return (
    <div className={cn('bg-muted h-1.5 w-full overflow-hidden rounded-full', className)} role="presentation">
      <div className={cn('h-full rounded-full', rateTone(rate, total))} style={{ width: `${Math.max(0, Math.min(100, total ? rate : 0))}%` }} />
    </div>
  );
}

/**
 * Risk Check value with a run button: the badge opens the full Delivery Lens result,
 * the ▶ button fetches a fresh one. Used in the customer profile, customer list and MVP list.
 */
export function RiskCheckValue({ customer, compact = false }: { customer: RiskCustomer; compact?: boolean }) {
  const { can } = useAuth();
  const [open, setOpen] = React.useState(false);
  const run = useRunRiskCheck(customer);
  const canRun = can('customers.update');
  const checked = Boolean(customer.riskCheckedAt);

  return (
    <span className="inline-flex items-center gap-1.5" onDoubleClick={(e) => e.stopPropagation()}>
      {customer.riskCheck || checked ? (
        <Hint label={checked ? `Delivery Lens · checked ${formatRelative(customer.riskCheckedAt)} — click for details` : 'Entered manually — click for details'}>
          <button
            type="button"
            className="focus-visible:ring-ring/50 rounded-md outline-none focus-visible:ring-[3px]"
            onClick={(e) => {
              e.stopPropagation();
              setOpen(true);
            }}
            aria-label={`Risk check details for ${customer.customerId}: ${customer.riskCheck || 'not set'}`}
          >
            <RiskBadge value={customer.riskCheck || 'NO DATA'} interactive />
          </button>
        </Hint>
      ) : (
        <span className="text-muted-foreground">—</span>
      )}
      {checked && customer.riskSuccessRate !== null && (
        <span className="text-muted-foreground tabular text-xs" title="Courier delivery success rate">
          {customer.riskSuccessRate}%
        </span>
      )}
      {!compact && checked && (customer.riskFraudCount ?? 0) > 0 && (
        <Badge variant="destructive" className="px-1 text-[10px]" title="Fraud reports">
          <AlertTriangle /> {customer.riskFraudCount}
        </Badge>
      )}
      {canRun && (
        <Hint label={checked ? 'Run the Delivery Lens check again' : 'Run a Delivery Lens risk check'}>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="text-primary size-6"
            disabled={run.isPending}
            aria-label={`Run risk check for ${customer.customerId}`}
            onClick={(e) => {
              e.stopPropagation();
              run.mutate();
            }}
          >
            {run.isPending ? <Loader2 className="animate-spin" /> : <Play className="fill-current" />}
          </Button>
        </Hint>
      )}
      <RiskCheckDialog customer={customer} open={open} onOpenChange={setOpen} />
    </span>
  );
}

export function RiskCheckDialog({ customer, open, onOpenChange }: { customer: RiskCustomer; open: boolean; onOpenChange: (open: boolean) => void }) {
  const { can } = useAuth();
  const [checkId, setCheckId] = React.useState<string | undefined>();
  const run = useRunRiskCheck(customer);
  const query = useQuery({
    queryKey: riskCheckKey(customer.id, checkId),
    queryFn: () => customerService.riskChecks(customer.id, checkId).then((r) => r.data),
    enabled: open,
  });

  React.useEffect(() => {
    if (!open) setCheckId(undefined);
  }, [open]);

  const check = query.data?.check;
  const history = query.data?.history ?? [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 p-0 sm:max-w-4xl" onClick={(e) => e.stopPropagation()}>
        <DialogHeader className="border-b p-5 pr-12">
          <DialogTitle className="flex items-center gap-2">
            <ShieldCheck className="text-primary size-5" /> Delivery Lens risk check
          </DialogTitle>
          <DialogDescription>
            {customer.name} · <span className="font-mono">{customer.phone}</span> · <span className="font-mono">{customer.customerId}</span>
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {query.isLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-20 w-full" />
              <Skeleton className="h-40 w-full" />
            </div>
          ) : query.isError ? (
            <p className="text-destructive text-sm">{errorMessage(query.error)}</p>
          ) : !check ? (
            <div className="flex flex-col items-center gap-3 py-10 text-center">
              <ShieldCheck className="text-muted-foreground size-10" />
              <p className="font-medium">No Delivery Lens check has been run for this customer yet.</p>
              {customer.riskCheck && (
                <p className="text-muted-foreground text-sm">
                  Current Risk Check <RiskBadge value={customer.riskCheck} /> was entered manually or imported.
                </p>
              )}
              {can('customers.update') && (
                <Button onClick={() => run.mutate()} disabled={run.isPending}>
                  {run.isPending ? <Loader2 className="animate-spin" /> : <Play className="fill-current" />} Run risk check
                </Button>
              )}
            </div>
          ) : (
            <>
              <ResultSummary result={check.result} risk={check.risk} />
              <CourierTable couriers={check.result.couriers} />
              <FraudReports couriers={check.result.couriers} />
            </>
          )}
        </div>

        {check && (
          <div className="bg-muted/40 flex flex-col gap-3 border-t px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-muted-foreground text-xs">
              Checked {formatDateTime(check.createdAt)}
              {check.checkedBy ? ` by ${check.checkedBy.name}` : ''} · phone <span className="font-mono">{check.phone}</span>
            </p>
            <div className="flex items-center gap-2">
              {history.length > 1 && (
                <Select value={check.id} onValueChange={(v) => setCheckId(v === history[0].id ? undefined : v)}>
                  <SelectTrigger size="sm" className="w-56" aria-label="Previous checks">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {history.map((h, i) => (
                      <SelectItem key={h.id} value={h.id}>
                        {formatDateTime(h.createdAt)} · {h.risk}
                        {i === 0 ? ' (latest)' : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              {can('customers.update') && (
                <Button
                  size="sm"
                  disabled={run.isPending}
                  onClick={() => {
                    setCheckId(undefined);
                    run.mutate();
                  }}
                >
                  {run.isPending ? <Loader2 className="animate-spin" /> : <Play className="fill-current" />} Run again
                </Button>
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function ResultSummary({ result, risk }: { result: DeliveryLensResult; risk: string }) {
  const tiles = [
    { label: 'Total parcels', value: formatNumber(result.total) },
    { label: 'Delivered', value: formatNumber(result.success), tone: 'text-success' },
    { label: 'Cancelled', value: formatNumber(result.cancel), tone: result.cancel ? 'text-destructive' : '' },
    { label: 'Fraud reports', value: formatNumber(result.fraudCount), tone: result.fraudCount ? 'text-destructive' : '' },
  ];
  return (
    <section className="grid gap-3 sm:grid-cols-[minmax(0,14rem)_1fr]">
      <div className="bg-muted/40 flex flex-col justify-center gap-2 rounded-lg border p-4">
        <span className="text-muted-foreground text-xs font-medium tracking-wide uppercase">Risk</span>
        <RiskBadge value={risk} className="px-3 py-1 text-base" />
        <div>
          <div className="mb-1 flex items-baseline justify-between text-xs">
            <span className="text-muted-foreground">Success rate</span>
            <span className="tabular text-sm font-semibold">{result.total ? `${result.successRate}%` : '—'}</span>
          </div>
          <RateBar rate={result.successRate} total={result.total} />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {tiles.map((t) => (
          <div key={t.label} className="rounded-lg border p-4">
            <div className="text-muted-foreground text-xs">{t.label}</div>
            <div className={cn('tabular mt-1 text-2xl font-semibold', t.tone)}>{t.value}</div>
          </div>
        ))}
        {result.fraudMessage && (
          <p
            className={cn(
              'col-span-full flex items-start gap-2 rounded-lg border px-3 py-2 text-sm',
              result.fraudFound ? 'border-destructive/30 bg-destructive/5 text-destructive' : 'text-muted-foreground',
            )}
          >
            {result.fraudFound && <AlertTriangle className="mt-0.5 size-4 shrink-0" />}
            {result.fraudMessage}
          </p>
        )}
      </div>
    </section>
  );
}

function CourierLogo({ courier }: { courier: CourierStat }) {
  const [broken, setBroken] = React.useState(false);
  if (!courier.logo || broken) {
    return (
      <span className="bg-muted text-muted-foreground flex size-7 shrink-0 items-center justify-center rounded">
        <Truck className="size-4" />
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- remote courier logos from the provider
    <img src={courier.logo} alt="" className="size-7 shrink-0 rounded bg-white object-contain p-0.5" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
  );
}

function CourierTable({ couriers }: { couriers: CourierStat[] }) {
  if (!couriers.length) return <p className="text-muted-foreground text-sm">Delivery Lens returned no courier history for this number.</p>;
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-semibold">Courier history</h3>
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-muted-foreground text-xs">
            <tr>
              <th className="px-3 py-2 text-left font-medium">Courier</th>
              <th className="px-3 py-2 text-right font-medium">Total</th>
              <th className="px-3 py-2 text-right font-medium">Delivered</th>
              <th className="px-3 py-2 text-right font-medium">Cancelled</th>
              <th className="w-40 px-3 py-2 text-left font-medium">Success rate</th>
              <th className="px-3 py-2 text-left font-medium">Rating</th>
              <th className="px-3 py-2 text-right font-medium">Fraud</th>
            </tr>
          </thead>
          <tbody>
            {couriers.map((c) => (
              <tr key={c.slug || c.courier} className="border-t">
                <td className="px-3 py-2">
                  <span className="flex items-center gap-2 font-medium">
                    <CourierLogo courier={c} /> {c.courier || c.slug}
                  </span>
                </td>
                <td className="tabular px-3 py-2 text-right">{formatNumber(c.total)}</td>
                <td className="tabular text-success px-3 py-2 text-right">{formatNumber(c.success)}</td>
                <td className={cn('tabular px-3 py-2 text-right', c.cancel ? 'text-destructive' : '')}>{formatNumber(c.cancel)}</td>
                <td className="px-3 py-2">
                  <span className="flex items-center gap-2">
                    <RateBar rate={c.successRate} total={c.total} className="w-20" />
                    <span className="tabular text-xs">{c.total ? `${c.successRate}%` : '—'}</span>
                  </span>
                </td>
                <td className="px-3 py-2 capitalize">{c.rating ? c.rating.replace(/[_-]+/g, ' ').toLowerCase() : <span className="text-muted-foreground">—</span>}</td>
                <td className="px-3 py-2 text-right">
                  {c.fraudCount ? <Badge variant="destructive">{c.fraudCount}</Badge> : <span className="text-muted-foreground">0</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function FraudReports({ couriers }: { couriers: CourierStat[] }) {
  const reports = couriers.flatMap((c) => c.fraudReports.map((r) => ({ ...r, courier: c.courier || c.slug })));
  const [expanded, setExpanded] = React.useState(reports.length <= 3);
  if (!reports.length) return null;
  const shown = expanded ? reports : reports.slice(0, 3);
  return (
    <section className="space-y-2">
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <AlertTriangle className="text-destructive size-4" /> Fraud reports
        <Badge variant="destructive">{reports.length}</Badge>
      </h3>
      <ul className="space-y-2">
        {shown.map((r, i) => (
          <FraudReportItem key={r.id || i} report={r} courier={r.courier} />
        ))}
      </ul>
      {reports.length > 3 && (
        <Button variant="ghost" size="sm" onClick={() => setExpanded((v) => !v)}>
          <ChevronDown className={cn('transition-transform', expanded && 'rotate-180')} />
          {expanded ? 'Show fewer' : `Show all ${pluralize(reports.length, 'report')}`}
        </Button>
      )}
    </section>
  );
}

function FraudReportItem({ report, courier }: { report: FraudReport; courier: string }) {
  return (
    <li className="space-y-1.5 rounded-lg border p-3 text-sm">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="font-medium">{report.name || 'Unnamed merchant'}</span>
        <Badge variant="outline">{courier}</Badge>
        {report.createdAt && <span className="text-muted-foreground text-xs">{formatDateTime(report.createdAt)}</span>}
      </div>
      {report.categories.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {report.categories.map((c) => (
            <Badge key={c} variant="warning">
              {c}
            </Badge>
          ))}
        </div>
      )}
      {report.details && <p className="bg-muted/40 rounded-md px-2.5 py-1.5 wrap-break-word whitespace-pre-wrap">{report.details}</p>}
      <div className="text-muted-foreground flex flex-wrap gap-x-3 text-xs">
        {report.phone && (
          <span>
            Phone <span className="font-mono">{report.phone}</span>
          </span>
        )}
        {report.consignmentId && (
          <span>
            Consignment <span className="font-mono">{report.consignmentId}</span>
          </span>
        )}
        {/^https:\/\//i.test(report.image) && (
          <a href={report.image} target="_blank" rel="noopener noreferrer" className="text-primary inline-flex items-center gap-1 hover:underline">
            Evidence image <ExternalLink className="size-3" />
          </a>
        )}
      </div>
    </li>
  );
}
