'use client';

import * as React from 'react';
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  LabelList,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from 'recharts';
import { BarChart3 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatCompactCurrency, formatCurrency, formatNumber } from '@/lib/format';
import { bucketLabel, statusLabel, type Bucket } from './report-meta';
import type { Report } from '@/types/api';

/* ───────── Shared chart chrome (theme tokens, so dark mode just works) ───────── */

const TICK = { fill: 'var(--muted-foreground)', fontSize: 11 };
const GRID_STROKE = 'var(--chart-grid)';
const AXIS_LINE = { stroke: 'var(--border)' };

type Row = Record<string, string | number>;

interface Series {
  key: string;
  label: string;
  color: string;
  /** Fill opacity, used for single-hue ordinal ramps. */
  opacity?: number;
  kind?: 'bar' | 'line';
  format: (v: number) => string;
}

const money = (v: number) => formatCurrency(v);
const count = (v: number) => formatNumber(v);

/** Legend rendered as HTML above the plot; identity never relies on color matching alone. */
function ChartLegend({ series }: { series: Series[] }) {
  return (
    <ul className="text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
      {series.map((s) => (
        <li key={s.key} className="flex items-center gap-1.5">
          {s.kind === 'line' ? (
            <span className="h-0.5 w-3.5 rounded-full" style={{ background: s.color }} />
          ) : (
            <span className="size-2.5 rounded-[3px]" style={{ background: s.color, opacity: s.opacity ?? 1 }} />
          )}
          {s.label}
        </li>
      ))}
    </ul>
  );
}

/** Tooltip listing every series for the hovered category, in legend order. */
function tooltip(series: Series[], title: (label: string, row: Row) => string, total?: { label: string; format: (v: number) => string }) {
  function Content({ active, payload, label }: TooltipContentProps) {
    if (!active || !payload?.length) return null;
    const row = (payload[0]?.payload ?? {}) as Row;
    const sum = series.reduce((s, x) => s + Number(row[x.key] ?? 0), 0);
    return (
      <div className="bg-popover text-popover-foreground min-w-44 rounded-md border px-3 py-2 text-xs shadow-md">
        <p className="text-muted-foreground mb-1">{title(String(label ?? ''), row)}</p>
        {series.map((s) => (
          <p key={s.key} className="flex items-center gap-2 py-0.5">
            {s.kind === 'line' ? (
              <span className="h-0.5 w-2.5 rounded-full" style={{ background: s.color }} />
            ) : (
              <span className="size-2 rounded-[2px]" style={{ background: s.color, opacity: s.opacity ?? 1 }} />
            )}
            <span>{s.label}</span>
            <span className="ml-auto pl-4 font-semibold tabular">{s.format(Number(row[s.key] ?? 0))}</span>
          </p>
        ))}
        {total && (
          <p className="mt-1 flex items-center gap-2 border-t pt-1">
            <span>{total.label}</span>
            <span className="ml-auto pl-4 font-semibold tabular">{total.format(sum)}</span>
          </p>
        )}
      </div>
    );
  }
  return Content;
}

function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[] }) {
  return (
    <div role="tablist" aria-label="Measure" className="bg-muted inline-flex rounded-md p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            'rounded px-2.5 py-1 text-xs font-medium transition-colors',
            value === o.value ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function EmptyChart({ text = 'No data for this period' }: { text?: string }) {
  return (
    <div className="text-muted-foreground flex h-56 flex-col items-center justify-center gap-2 text-sm">
      <BarChart3 className="size-8 opacity-40" />
      {text}
    </div>
  );
}

const truncate = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/* ───────── Period charts ───────── */

function SalesByPeriod({ rows, bucket }: { rows: Row[]; bucket: Bucket }) {
  const [measure, setMeasure] = React.useState<'value' | 'orders'>('value');
  // Order value and COD share one currency axis; orders get their own chart (never a dual axis).
  const series: Series[] =
    measure === 'value'
      ? [
          { key: 'revenue', label: 'Order value', color: 'var(--chart-1)', kind: 'bar', format: money },
          { key: 'cod', label: 'COD', color: 'var(--chart-2)', kind: 'line', format: money },
        ]
      : [{ key: 'orders', label: 'Orders', color: 'var(--chart-1)', kind: 'bar', format: count }];
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {series.length > 1 ? <ChartLegend series={series} /> : <span className="text-muted-foreground text-xs">Orders per {bucket}</span>}
        <Segmented
          value={measure}
          onChange={setMeasure}
          options={[
            { value: 'value', label: 'Order value & COD' },
            { value: 'orders', label: 'Orders' },
          ]}
        />
      </div>
      <div className="h-72" role="img" aria-label={`${series.map((s) => s.label).join(' and ')} by ${bucket}`}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke={GRID_STROKE} />
            <XAxis dataKey="label" tickFormatter={(v: string) => bucketLabel(v, bucket)} tickLine={false} axisLine={AXIS_LINE} tick={TICK} minTickGap={24} />
            <YAxis
              tickFormatter={(v: number) => (measure === 'value' ? formatCompactCurrency(v) : formatNumber(v))}
              tickLine={false}
              axisLine={false}
              tick={TICK}
              width={64}
              allowDecimals={false}
            />
            <Tooltip cursor={{ fill: 'var(--muted)', opacity: 0.6 }} content={tooltip(series, (l) => bucketLabel(l, bucket, true))} />
            {measure === 'value' ? (
              <>
                <Bar dataKey="revenue" name="Order value" fill="var(--chart-1)" radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
                <Line
                  dataKey="cod"
                  name="COD"
                  type="monotone"
                  stroke="var(--chart-2)"
                  strokeWidth={2}
                  dot={false}
                  activeDot={{ r: 4, strokeWidth: 2, stroke: 'var(--card)', fill: 'var(--chart-2)' }}
                  isAnimationActive={false}
                />
              </>
            ) : (
              <Bar dataKey="orders" name="Orders" fill="var(--chart-1)" radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
            )}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

function IssuesByPeriod({ rows, bucket }: { rows: Row[]; bucket: Bucket }) {
  const series: Series[] = [
    { key: 'open', label: 'Open / in progress', color: 'var(--chart-1)', format: count },
    { key: 'resolved', label: 'Resolved / closed', color: 'var(--chart-2)', format: count },
  ];
  return (
    <div className="flex flex-col gap-3">
      <ChartLegend series={series} />
      <div className="h-72" role="img" aria-label={`Issues logged per ${bucket}, open and resolved`}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke={GRID_STROKE} />
            <XAxis dataKey="label" tickFormatter={(v: string) => bucketLabel(v, bucket)} tickLine={false} axisLine={AXIS_LINE} tick={TICK} minTickGap={24} />
            <YAxis tickFormatter={(v: number) => formatNumber(v)} tickLine={false} axisLine={false} tick={TICK} width={40} allowDecimals={false} />
            <Tooltip cursor={{ fill: 'var(--muted)', opacity: 0.6 }} content={tooltip(series, (l) => bucketLabel(l, bucket, true), { label: 'Total', format: count })} />
            <Bar dataKey="open" stackId="issues" fill="var(--chart-1)" stroke="var(--card)" strokeWidth={1} maxBarSize={24} isAnimationActive={false} />
            <Bar dataKey="resolved" stackId="issues" fill="var(--chart-2)" stroke="var(--card)" strokeWidth={1} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

/** Two small multiples sharing the x-axis: the running total and the new customers per bucket. */
function CustomerGrowth({ rows, bucket }: { rows: Row[]; bucket: Bucket }) {
  const totalSeries: Series[] = [{ key: 'total', label: 'Total customers', color: 'var(--chart-1)', kind: 'line', format: count }];
  const newSeries: Series[] = [{ key: 'created', label: 'New customers', color: 'var(--chart-1)', format: count }];
  const title = (l: string) => bucketLabel(l, bucket, true);
  return (
    <div className="flex flex-col gap-4">
      <div>
        <p className="mb-1 text-xs font-medium">Total customers</p>
        <div className="h-44" role="img" aria-label={`Total customers by ${bucket}`}>
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={rows} syncId="customer-growth" margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="growth-fill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.18} />
                  <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke={GRID_STROKE} />
              <XAxis dataKey="label" tickFormatter={(v: string) => bucketLabel(v, bucket)} tickLine={false} axisLine={AXIS_LINE} tick={TICK} minTickGap={24} />
              <YAxis tickFormatter={(v: number) => formatNumber(v)} tickLine={false} axisLine={false} tick={TICK} width={52} allowDecimals={false} domain={['auto', 'auto']} />
              <Tooltip cursor={{ stroke: 'var(--muted-foreground)', strokeDasharray: '3 3' }} content={tooltip(totalSeries, title)} />
              <Area
                dataKey="total"
                type="monotone"
                stroke="var(--chart-1)"
                strokeWidth={2}
                fill="url(#growth-fill)"
                dot={false}
                activeDot={{ r: 4, strokeWidth: 2, stroke: 'var(--card)', fill: 'var(--chart-1)' }}
                isAnimationActive={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>
      <div>
        <p className="mb-1 text-xs font-medium">New customers per {bucket}</p>
        <div className="h-36" role="img" aria-label={`New customers by ${bucket}`}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rows} syncId="customer-growth" margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke={GRID_STROKE} />
              <XAxis dataKey="label" tickFormatter={(v: string) => bucketLabel(v, bucket)} tickLine={false} axisLine={AXIS_LINE} tick={TICK} minTickGap={24} />
              <YAxis tickFormatter={(v: number) => formatNumber(v)} tickLine={false} axisLine={false} tick={TICK} width={52} allowDecimals={false} />
              <Tooltip cursor={{ fill: 'var(--muted)', opacity: 0.6 }} content={tooltip(newSeries, title)} />
              <Bar dataKey="created" fill="var(--chart-1)" radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}

/* ───────── Ranked / categorical charts ───────── */

/** Horizontal ranked bars of order value, one hue, value labelled at the tip. */
function RankedBars({ rows, nameOf, limit, caption }: { rows: Row[]; nameOf: (r: Row) => string; limit: number; caption: string }) {
  const data = rows
    .filter((r) => Number(r.revenue) > 0)
    .slice(0, limit)
    .map((r) => ({ ...r, __name: nameOf(r) }));
  if (!data.length) return <EmptyChart />;
  const tipSeries: Series[] = [
    { key: 'revenue', label: 'Order value', color: 'var(--chart-1)', format: money },
    { key: 'orders', label: 'Orders', color: 'transparent', format: count },
  ];
  return (
    <div className="flex flex-col gap-2">
      <p className="text-muted-foreground text-xs">{caption}</p>
      <div style={{ height: data.length * 34 + 24 }} role="img" aria-label={caption}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} layout="vertical" margin={{ top: 0, right: 72, left: 0, bottom: 0 }} barCategoryGap={8}>
            <CartesianGrid horizontal={false} stroke={GRID_STROKE} />
            <XAxis type="number" tickFormatter={(v: number) => formatCompactCurrency(v)} tickLine={false} axisLine={false} tick={TICK} />
            <YAxis
              type="category"
              dataKey="__name"
              width={140}
              tickLine={false}
              axisLine={AXIS_LINE}
              tick={TICK}
              tickFormatter={(v: string) => truncate(String(v), 20)}
              interval={0}
            />
            <Tooltip cursor={{ fill: 'var(--muted)', opacity: 0.6 }} content={tooltip(tipSeries, (_l, r) => String(r.__name))} />
            <Bar dataKey="revenue" fill="var(--chart-1)" radius={[0, 4, 4, 0]} maxBarSize={20} isAnimationActive={false}>
              <LabelList dataKey="revenue" position="right" formatter={(v: unknown) => formatCompactCurrency(Number(v))} style={{ fill: 'var(--muted-foreground)', fontSize: 11 }} />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

const PRIORITY_RAMP: Series[] = [
  { key: 'LOW', label: 'Low', color: 'var(--chart-1)', opacity: 0.3, format: count },
  { key: 'MEDIUM', label: 'Medium', color: 'var(--chart-1)', opacity: 0.5, format: count },
  { key: 'HIGH', label: 'High', color: 'var(--chart-1)', opacity: 0.75, format: count },
  { key: 'URGENT', label: 'Urgent', color: 'var(--chart-1)', opacity: 1, format: count },
];

/** Stacked columns per status; priority is ordinal, so it uses one hue from light (low) to dark (urgent). */
function IssuesByStatus({ rows }: { rows: Row[] }) {
  if (!rows.some((r) => Number(r.total) > 0)) return <EmptyChart text="No issues logged in this period" />;
  return (
    <div className="flex flex-col gap-3">
      <ChartLegend series={PRIORITY_RAMP} />
      <div className="h-72" role="img" aria-label="Issues by status, stacked by priority">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke={GRID_STROKE} />
            <XAxis dataKey="label" tickFormatter={(v: string) => statusLabel(v)} tickLine={false} axisLine={AXIS_LINE} tick={TICK} />
            <YAxis tickFormatter={(v: number) => formatNumber(v)} tickLine={false} axisLine={false} tick={TICK} width={40} allowDecimals={false} />
            <Tooltip cursor={{ fill: 'var(--muted)', opacity: 0.6 }} content={tooltip(PRIORITY_RAMP, (l) => statusLabel(l), { label: 'Total', format: count })} />
            {PRIORITY_RAMP.map((s, i) => (
              <Bar
                key={s.key}
                dataKey={s.key}
                stackId="priority"
                fill={s.color}
                fillOpacity={s.opacity}
                stroke="var(--card)"
                strokeWidth={1}
                radius={i === PRIORITY_RAMP.length - 1 ? [4, 4, 0, 0] : undefined}
                maxBarSize={48}
                isAnimationActive={false}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

/** Picks the chart that suits the report type. */
export function ReportChart({ report }: { report: Report }) {
  const rows = report.rows as Row[];
  const bucket = report.range.bucket;
  const hasValues = rows.some((r) => Object.entries(r).some(([k, v]) => k !== 'label' && typeof v === 'number' && v !== 0));
  if (!rows.length || !hasValues) return <EmptyChart />;

  switch (report.type) {
    case 'sales-by-period':
      return <SalesByPeriod rows={rows} bucket={bucket} />;
    case 'issues-by-period':
      return <IssuesByPeriod rows={rows} bucket={bucket} />;
    case 'customer-growth':
      return <CustomerGrowth rows={rows} bucket={bucket} />;
    case 'issues-by-status':
      return <IssuesByStatus rows={rows} />;
    case 'top-customers':
      return (
        <RankedBars
          rows={rows}
          limit={10}
          nameOf={(r) => `${r.name || r.customerId}`}
          caption={rows.length > 10 ? `Top 10 of ${formatNumber(rows.length)} customers by order value — all are listed in the table` : 'Customers by order value'}
        />
      );
    case 'sales-by-district':
    case 'sales-by-division':
    case 'sales-by-zone':
    case 'sales-by-agent': {
      const noun = { 'sales-by-district': 'districts', 'sales-by-division': 'divisions', 'sales-by-zone': 'zones', 'sales-by-agent': 'agents' }[report.type];
      const limit = 15;
      return (
        <RankedBars
          rows={rows}
          limit={limit}
          nameOf={(r) => String(r.label)}
          caption={rows.length > limit ? `Top ${limit} of ${formatNumber(rows.length)} ${noun} by order value — all are listed in the table` : `Order value by ${noun.slice(0, -1)}`}
        />
      );
    }
    default:
      return <EmptyChart />;
  }
}
