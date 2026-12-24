'use client';

import * as React from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Info, Loader2, MapPin, Package, TriangleAlert, Users, Wallet } from 'lucide-react';
import { dashboardService } from '@/services/modules';
import { errorMessage } from '@/services/api-client';
import { useAuth } from '@/providers/auth-provider';
import { formatCompactCurrency, formatMoney, formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Hint } from '@/components/ui/tooltip';
import { PageHeader } from '@/components/shared/page-header';
import { DateRangeFilter } from '@/components/shared/filters';
import { NoAccess } from '@/components/admin/no-access';
import { BdMap, useBdMap, useGeometry } from '@/components/geo/bd-map';
import type { DistrictStats, GeoSummary } from '@/types/api';

/* ───────────────────────── metrics ───────────────────────── */

type MetricKey = 'revenue' | 'orders' | 'customers' | 'issues';

interface Metric {
  key: MetricKey;
  label: string;
  short: string;
  icon: typeof Wallet;
  value: (d: DistrictStats) => number;
  format: (n: number) => string;
}

const METRICS: Metric[] = [
  { key: 'revenue', label: 'Order value', short: 'value', icon: Wallet, value: (d) => Number(d.revenue), format: (n) => formatMoney(n) },
  { key: 'orders', label: 'Orders', short: 'orders', icon: Package, value: (d) => d.orders, format: formatNumber },
  { key: 'customers', label: 'Customers', short: 'customers', icon: Users, value: (d) => d.customers, format: formatNumber },
  { key: 'issues', label: 'Issues', short: 'issues', icon: TriangleAlert, value: (d) => d.issues, format: formatNumber },
];

const BINS = 6;

/**
 * Quantile bins over the districts that actually have a value.
 *
 * Orders and value are heavily skewed — Dhaka alone outweighs most of the country, and a
 * single mis-keyed price can outweigh Dhaka. A linear scale would paint 63 districts the
 * same pale step and tell the reader nothing, so the ramp is cut at quantiles and the
 * legend states the real range of every step.
 */
function useScale(districts: DistrictStats[] | undefined, metric: Metric) {
  return React.useMemo(() => {
    const values = (districts ?? []).map(metric.value).filter((v) => v > 0).sort((a, b) => a - b);
    if (!values.length) return { thresholds: [] as number[], bin: () => 0, max: 0 };

    const thresholds: number[] = [];
    for (let i = 1; i < BINS; i++) {
      const v = values[Math.floor((i / BINS) * values.length)];
      // Skip a cut that repeats the previous one (lots of districts sharing a value).
      if (thresholds.at(-1) !== v) thresholds.push(v);
    }
    const bin = (v: number) => {
      if (v <= 0) return 0;
      let step = 1;
      for (const t of thresholds) if (v >= t) step += 1;
      return Math.min(step, BINS);
    };
    return { thresholds, bin, max: values.at(-1) ?? 0 };
  }, [districts, metric]);
}

const binColor = (step: number) => `var(--map-${step})`;

/* ───────────────────────── page ───────────────────────── */

export default function HeatmapPage() {
  const { can } = useAuth();
  const allowed = can('dashboard.view');

  const [metricKey, setMetricKey] = React.useState<MetricKey>('revenue');
  const [range, setRange] = React.useState<{ from?: string; to?: string }>({});
  const [infer, setInfer] = React.useState(true);
  const [selected, setSelected] = React.useState<string | null>(null);
  const [hover, setHover] = React.useState<{ district: string; x: number; y: number } | null>(null);

  const metric = METRICS.find((m) => m.key === metricKey) ?? METRICS[0];

  const query = useQuery({
    queryKey: ['geo-summary', range.from, range.to, infer],
    queryFn: () => dashboardService.geo({ dateFrom: range.from, dateTo: range.to, infer: String(infer) }).then((r) => r.data),
    placeholderData: keepPreviousData,
    enabled: allowed,
  });

  const map = useBdMap();
  const geometry = useGeometry(map.data);
  const data: GeoSummary | undefined = query.data;
  const scale = useScale(data?.districts, metric);

  const byDistrict = React.useMemo(() => new Map((data?.districts ?? []).map((d) => [d.district, d])), [data]);
  const ranked = React.useMemo(
    () => [...(data?.districts ?? [])].sort((a, b) => metric.value(b) - metric.value(a)),
    [data, metric],
  );

  const fillFor = React.useCallback(
    (district: string) => {
      const row = byDistrict.get(district);
      return binColor(row ? scale.bin(metric.value(row)) : 0);
    },
    [byDistrict, scale, metric],
  );

  if (!allowed) return <NoAccess title="Heatmap" permission="dashboard.view" />;

  const hoveredRow = hover ? byDistrict.get(hover.district) : null;
  const selectedRow = selected ? byDistrict.get(selected) : null;
  const coverage = data?.coverage;
  const placed = coverage ? coverage.ordersRecorded + coverage.ordersInferred : 0;
  const placedPct = coverage?.totalOrders ? Math.round((placed / coverage.totalOrders) * 100) : 0;

  return (
    <>
      <PageHeader
        title="Heatmap"
        description="Where the orders go. Darker districts carry more; hover for the numbers, click to pin a district."
      />

      {/* Filters in one row above the chart. */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="bg-muted/60 inline-flex rounded-lg p-0.5">
          {METRICS.map((m) => (
            <button
              key={m.key}
              type="button"
              onClick={() => setMetricKey(m.key)}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                m.key === metricKey ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <m.icon className="size-3.5" /> {m.label}
            </button>
          ))}
        </div>

        <DateRangeFilter value={range} onChange={setRange} label="Order date" />

        <Hint label="Legacy sheets left District blank. When on, an order with no district is placed using the district named in its address.">
          <Button type="button" variant={infer ? 'secondary' : 'outline'} size="sm" onClick={() => setInfer((v) => !v)}>
            <MapPin /> Read district from address{infer ? ': on' : ': off'}
          </Button>
        </Hint>

        {query.isFetching && <Loader2 className="text-muted-foreground size-4 animate-spin" />}
      </div>

      {query.isError ? (
        <Card>
          <CardContent className="py-8 text-center text-sm">{errorMessage(query.error)}</CardContent>
        </Card>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-5">
          {/* ── the map ── */}
          <Card className="lg:col-span-3">
            <CardHeader>
              <CardTitle className="text-base">{metric.label} by district</CardTitle>
              <CardDescription>
                {data?.range ? `${data.range.from} – ${data.range.to}` : 'All time'} · {formatNumber(64 - (data?.totals.districtsWithNoOrders ?? 64))} of 64
                districts with orders
              </CardDescription>
            </CardHeader>
            <CardContent>
              {!geometry || !data ? (
                <Skeleton className="aspect-[4/5] w-full" />
              ) : (
                <div className="relative">
                  <div className="mx-auto aspect-[4/5] max-h-[560px]">
                    <BdMap
                      geometry={geometry}
                      fillFor={fillFor}
                      selected={selected}
                      highlighted={hover?.district ?? null}
                      onHover={(district, point) => setHover(district && point ? { district, x: point.x, y: point.y } : null)}
                      onSelect={(d) => setSelected((cur) => (cur === d ? null : d))}
                    />
                  </div>
                  {hoveredRow && hover && <MapTooltip row={hoveredRow} metric={metric} x={hover.x} y={hover.y} />}
                </div>
              )}

              <Legend scale={scale} metric={metric} />

              {map.error && <p className="text-destructive mt-2 text-xs">{map.error}</p>}
            </CardContent>
          </Card>

          {/* ── the same numbers as text: ranking doubles as the table view ── */}
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle className="text-base">Ranked districts</CardTitle>
              <CardDescription>
                {selectedRow ? `${selectedRow.district} pinned — click it again to clear` : 'Click a row or a district to pin it'}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {!data ? (
                <Skeleton className="h-96 w-full" />
              ) : (
                <div className="max-h-[560px] overflow-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-card sticky top-0 z-10">
                      <tr className="text-muted-foreground border-b text-[11px] uppercase">
                        <th className="w-7 py-1.5 text-left font-medium">#</th>
                        <th className="py-1.5 text-left font-medium">District</th>
                        <th className="py-1.5 text-right font-medium">{metric.label}</th>
                        <th className="w-24 py-1.5 text-left font-medium">Share</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ranked.map((row, i) => {
                        const v = metric.value(row);
                        const share = scale.max ? (v / scale.max) * 100 : 0;
                        const isSel = selected === row.district;
                        return (
                          <tr
                            key={row.district}
                            onMouseEnter={() => setHover({ district: row.district, x: 0, y: 0 })}
                            onMouseLeave={() => setHover(null)}
                            onClick={() => setSelected((cur) => (cur === row.district ? null : row.district))}
                            className={cn(
                              'hover:bg-muted/50 cursor-pointer border-b last:border-0',
                              isSel && 'bg-primary/5 hover:bg-primary/10',
                            )}
                          >
                            <td className="text-muted-foreground py-1.5 text-xs tabular">{i + 1}</td>
                            <td className="py-1.5">
                              <span className="flex items-center gap-1.5">
                                <span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: binColor(scale.bin(v)) }} />
                                <span className={cn('truncate', isSel && 'font-medium')}>{row.district}</span>
                              </span>
                            </td>
                            <td className="py-1.5 text-right tabular">{v === 0 ? <span className="text-muted-foreground">—</span> : metric.format(v)}</td>
                            <td className="py-1.5 pl-2">
                              <span className="bg-muted block h-1.5 w-full overflow-hidden rounded-full">
                                <span className="block h-full rounded-full" style={{ width: `${share}%`, background: binColor(scale.bin(v)) }} />
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* ── pinned district detail ── */}
      {selectedRow && <DistrictDetail row={selectedRow} onClear={() => setSelected(null)} />}

      {/* ── how complete the map is ── */}
      {coverage && (
        <Card className="mt-4">
          <CardContent className="flex flex-wrap items-start gap-x-6 gap-y-2 py-4 text-sm">
            <span className="flex items-center gap-2 font-medium">
              <Info className="text-muted-foreground size-4" /> Map coverage
            </span>
            <span>
              <span className="tabular font-semibold">{formatNumber(placed)}</span> of {formatNumber(coverage.totalOrders)} orders placed{' '}
              <span className="text-muted-foreground">({placedPct}%)</span>
            </span>
            <span className="text-muted-foreground">
              {formatNumber(coverage.ordersRecorded)} from a recorded district
              {coverage.inferEnabled && <> · {formatNumber(coverage.ordersInferred)} read from the address</>}
              {' · '}
              {formatNumber(coverage.ordersUnplaced)} address with no district
              {' · '}
              {formatNumber(coverage.ordersNoAddress)} no address
            </span>
            {data?.unmapped.length ? (
              <span className="text-muted-foreground">
                Unrecognised districts: {data.unmapped.slice(0, 4).map((u) => u.name).join(', ')}
              </span>
            ) : null}
          </CardContent>
        </Card>
      )}

      <p className="text-muted-foreground mt-3 text-[11px]">
        District boundaries: geoBoundaries (gbOpen BGD ADM2), CC BY 3.0 IGO.
      </p>
    </>
  );
}

/* ───────────────────────── pieces ───────────────────────── */

function MapTooltip({ row, metric, x, y }: { row: DistrictStats; metric: Metric; x: number; y: number }) {
  // Hovering the ranked list reports no pointer position; the map tooltip is then skipped.
  if (!x && !y) return null;
  return (
    <div
      className="pointer-events-none fixed z-50 max-w-56 rounded-lg border bg-popover px-3 py-2 text-xs shadow-md"
      style={{ left: Math.min(x + 14, (typeof window !== 'undefined' ? window.innerWidth : 0) - 240), top: y + 14 }}
      role="tooltip"
    >
      <p className="text-sm font-semibold">{row.district}</p>
      <p className="text-muted-foreground mb-1.5">{row.division} division</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
        {METRICS.map((m) => (
          <React.Fragment key={m.key}>
            <dt className={cn('text-muted-foreground', m.key === metric.key && 'text-foreground font-medium')}>{m.label}</dt>
            <dd className={cn('text-right tabular', m.key === metric.key && 'font-semibold')}>{m.format(m.value(row))}</dd>
          </React.Fragment>
        ))}
      </dl>
      {row.inferredOrders > 0 && (
        <p className="text-muted-foreground mt-1.5 border-t pt-1.5">
          {formatNumber(row.inferredOrders)} of {formatNumber(row.orders)} placed by address
        </p>
      )}
    </div>
  );
}

function Legend({ scale, metric }: { scale: ReturnType<typeof useScale>; metric: Metric }) {
  const steps = scale.thresholds.length + 1;
  const label = (i: number) => {
    const lo = i === 0 ? null : scale.thresholds[i - 1];
    const hi = i < scale.thresholds.length ? scale.thresholds[i] : null;
    if (lo === null) return `< ${compact(hi ?? 0, metric)}`;
    if (hi === null) return `${compact(lo, metric)}+`;
    return compact(lo, metric);
  };

  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
      <span className="text-muted-foreground text-xs">{metric.label}</span>
      <span className="flex items-end gap-0.5">
        {Array.from({ length: steps }).map((_, i) => (
          <span key={i} className="flex flex-col items-center gap-1">
            <span className="h-3 w-9 rounded-[2px]" style={{ background: `var(--map-${i + 1})` }} />
            <span className="text-muted-foreground text-[10px] tabular">{label(i)}</span>
          </span>
        ))}
      </span>
      <span className="flex items-center gap-1.5">
        <span className="size-3 rounded-[2px] border" style={{ background: 'var(--map-0)' }} />
        <span className="text-muted-foreground text-[10px]">none</span>
      </span>
    </div>
  );
}

function compact(n: number, metric: Metric) {
  if (metric.key === 'revenue') return formatCompactCurrency(n);
  if (n >= 1000) return `${Math.round(n / 100) / 10}k`;
  return formatNumber(n);
}

function DistrictDetail({ row, onClear }: { row: DistrictStats; onClear: () => void }) {
  const items = [
    { label: 'Order value', value: formatMoney(row.revenue) },
    { label: 'Orders', value: formatNumber(row.orders) },
    { label: 'Cancelled', value: formatNumber(row.cancelledOrders) },
    { label: 'Customers', value: formatNumber(row.customers) },
    { label: 'Issues', value: formatNumber(row.issues) },
  ];
  return (
    <Card className="mt-4">
      <CardContent className="flex flex-wrap items-center gap-x-8 gap-y-3 py-4">
        <span className="flex items-center gap-2">
          <MapPin className="text-muted-foreground size-4" />
          <span className="font-semibold">{row.district}</span>
          <Badge variant="muted">{row.division}</Badge>
        </span>
        {items.map((i) => (
          <span key={i.label} className="flex flex-col">
            <span className="text-muted-foreground text-[11px]">{i.label}</span>
            <span className="tabular font-medium">{i.value}</span>
          </span>
        ))}
        <Button variant="ghost" size="sm" className="ml-auto" onClick={onClear}>
          Clear
        </Button>
      </CardContent>
    </Card>
  );
}
