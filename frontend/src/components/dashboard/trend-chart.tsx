'use client';

import * as React from 'react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatCompactCurrency, formatCurrency, formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';

type Metric = 'revenue' | 'orders' | 'cod';
type Bucket = 'day' | 'week' | 'month';

const METRICS: { key: Metric; label: string; money: boolean }[] = [
  { key: 'revenue', label: 'Order value', money: true },
  { key: 'orders', label: 'Orders', money: false },
  { key: 'cod', label: 'COD', money: true },
];

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function bucketLabel(iso: string, bucket: Bucket, long = false): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (bucket === 'month') return `${MONTHS[m - 1]} ${long ? y : String(y).slice(2)}`;
  const day = `${String(d).padStart(2, '0')} ${MONTHS[m - 1]}`;
  if (bucket === 'week') return long ? `Week of ${day} ${y}` : day;
  return long ? `${day} ${y}` : day;
}

export interface TrendPoint {
  bucket: string;
  orders: number;
  revenue: number;
  cod: number;
}

/** One measure at a time (never a dual axis); switch measures with the segmented control. */
export function TrendChart({ data, bucket }: { data: TrendPoint[]; bucket: Bucket }) {
  const [metric, setMetric] = React.useState<Metric>('revenue');
  const def = METRICS.find((m) => m.key === metric)!;
  const format = (v: number) => (def.money ? formatCurrency(v) : formatNumber(v));
  const total = data.reduce((s, p) => s + p[metric], 0);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-muted-foreground text-xs">Total in period</p>
          <p className="text-lg font-semibold tabular">{format(total)}</p>
        </div>
        <div role="tablist" aria-label="Measure" className="bg-muted inline-flex rounded-md p-0.5">
          {METRICS.map((m) => (
            <button
              key={m.key}
              type="button"
              role="tab"
              aria-selected={metric === m.key}
              onClick={() => setMetric(m.key)}
              className={cn(
                'rounded px-2.5 py-1 text-xs font-medium transition-colors',
                metric === m.key ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>
      <div className="h-64" role="img" aria-label={`${def.label} by ${bucket}`}>
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <defs>
              <linearGradient id="trend-fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.22} />
                <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
            <XAxis
              dataKey="bucket"
              tickFormatter={(v: string) => bucketLabel(v, bucket)}
              tickLine={false}
              axisLine={{ stroke: 'var(--border)' }}
              tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }}
              minTickGap={28}
            />
            <YAxis
              tickFormatter={(v: number) => (def.money ? formatCompactCurrency(v) : formatNumber(v))}
              tickLine={false}
              axisLine={false}
              tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }}
              width={60}
              allowDecimals={false}
            />
            <Tooltip
              cursor={{ stroke: 'var(--muted-foreground)', strokeDasharray: '3 3' }}
              content={({ active, payload, label }) =>
                active && payload?.length ? (
                  <div className="bg-popover text-popover-foreground rounded-md border px-3 py-2 text-xs shadow-md">
                    <p className="text-muted-foreground mb-1">{bucketLabel(String(label), bucket, true)}</p>
                    <p className="flex items-center gap-2">
                      <span className="size-2 rounded-full" style={{ background: 'var(--chart-1)' }} />
                      <span>{def.label}</span>
                      <span className="ml-auto pl-3 font-semibold tabular">{format(Number(payload[0].value))}</span>
                    </p>
                  </div>
                ) : null
              }
            />
            <Area
              type="monotone"
              dataKey={metric}
              stroke="var(--chart-1)"
              strokeWidth={2}
              fill="url(#trend-fill)"
              dot={false}
              activeDot={{ r: 4, strokeWidth: 2, stroke: 'var(--card)', fill: 'var(--chart-1)' }}
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
