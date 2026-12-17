'use client';

import * as React from 'react';
import { Check, ChevronDown, Filter, Search, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { isoDaysAgo, todayIso } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

/** Search box with a clear button. */
export function SearchInput({ value, onChange, placeholder = 'Search…', className }: { value: string; onChange: (v: string) => void; placeholder?: string; className?: string }) {
  return (
    <div className={cn('relative w-full sm:w-72', className)}>
      <Search className="text-muted-foreground absolute top-1/2 left-2.5 size-4 -translate-y-1/2" />
      <Input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="h-8 pr-8 pl-8" aria-label={placeholder} />
      {value && (
        <button type="button" onClick={() => onChange('')} className="text-muted-foreground hover:text-foreground absolute top-1/2 right-2 -translate-y-1/2" aria-label="Clear search">
          <X className="size-4" />
        </button>
      )}
    </div>
  );
}

export interface DateRange {
  from?: string;
  to?: string;
}

const PRESETS: { label: string; days?: number; range?: () => DateRange }[] = [
  { label: 'Today', days: 0 },
  { label: 'Last 7 days', days: 6 },
  { label: 'Last 30 days', days: 29 },
  { label: 'Last 90 days', days: 89 },
  {
    label: 'This month',
    range: () => {
      const d = new Date();
      return { from: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`, to: todayIso() };
    },
  },
  { label: 'This year', range: () => ({ from: `${new Date().getFullYear()}-01-01`, to: todayIso() }) },
];

/** From/To date inputs with quick presets. Dates are YYYY-MM-DD strings. */
export function DateRangeFilter({ value, onChange, label = 'Date' }: { value: DateRange; onChange: (v: DateRange) => void; label?: string }) {
  const active = Boolean(value.from || value.to);
  const text = active ? `${value.from ?? '…'} → ${value.to ?? '…'}` : label;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className={cn('border-dashed', active && 'border-solid')}>
          {text}
          {active ? (
            <X
              className="size-3.5 opacity-60 hover:opacity-100"
              onClick={(e) => {
                e.stopPropagation();
                onChange({});
              }}
            />
          ) : (
            <ChevronDown className="size-3.5 opacity-60" />
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 space-y-3">
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <Label className="text-xs">From</Label>
            <Input type="date" value={value.from ?? ''} max={value.to} onChange={(e) => onChange({ ...value, from: e.target.value || undefined })} className="h-8" />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">To</Label>
            <Input type="date" value={value.to ?? ''} min={value.from} onChange={(e) => onChange({ ...value, to: e.target.value || undefined })} className="h-8" />
          </div>
        </div>
        <div className="flex flex-wrap gap-1">
          {PRESETS.map((p) => (
            <Button
              key={p.label}
              variant="secondary"
              size="xs"
              onClick={() => onChange(p.range ? p.range() : { from: isoDaysAgo(p.days!), to: todayIso() })}
            >
              {p.label}
            </Button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** Checkbox list in a popover for multi-value filters (district, status, …). */
export function MultiSelectFilter({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { label: string; value: string }[];
  value: string[];
  onChange: (v: string[]) => void;
}) {
  const [query, setQuery] = React.useState('');
  const shown = options.filter((o) => o.label.toLowerCase().includes(query.toLowerCase()));
  const toggle = (v: string) => onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className={cn('border-dashed', value.length && 'border-solid')}>
          {label}
          {value.length > 0 && <span className="bg-primary/15 text-primary rounded px-1.5 text-[11px] font-semibold">{value.length}</span>}
          <ChevronDown className="size-3.5 opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-60 p-0">
        {options.length > 8 && (
          <div className="border-b p-2">
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`Search ${label.toLowerCase()}…`} className="h-8" />
          </div>
        )}
        <ul className="max-h-64 overflow-y-auto p-1">
          {shown.length === 0 && <li className="text-muted-foreground px-2 py-3 text-center text-sm">No options</li>}
          {shown.map((o) => {
            const checked = value.includes(o.value);
            return (
              <li key={o.value}>
                <button type="button" onClick={() => toggle(o.value)} className="hover:bg-accent flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm">
                  <span className={cn('flex size-4 items-center justify-center rounded-[4px] border', checked && 'bg-primary border-primary text-primary-foreground')}>
                    {checked && <Check className="size-3" />}
                  </span>
                  <span className="truncate">{o.label}</span>
                </button>
              </li>
            );
          })}
        </ul>
        {value.length > 0 && (
          <div className="border-t p-1">
            <Button variant="ghost" size="sm" className="w-full" onClick={() => onChange([])}>
              Clear
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

/** Single-choice dropdown filter with an "Any" option. */
export function SelectFilter({
  label,
  options,
  value,
  onChange,
  className,
}: {
  label: string;
  options: { label: string; value: string }[];
  value?: string;
  onChange: (v: string | undefined) => void;
  className?: string;
}) {
  return (
    <Select value={value ?? '__any'} onValueChange={(v) => onChange(v === '__any' ? undefined : v)}>
      <SelectTrigger size="sm" className={cn('w-auto min-w-32 gap-1.5', !value && 'border-dashed', className)} aria-label={label}>
        <span className="text-muted-foreground">{label}:</span>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="__any">Any</SelectItem>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** Min/max numeric range inputs inside a popover ("More filters"). */
export function RangeFields({
  label,
  min,
  max,
  onChange,
}: {
  label: string;
  min?: string;
  max?: string;
  onChange: (min?: string, max?: string) => void;
}) {
  const clean = (v: string) => v.replace(/[^\d.]/g, '') || undefined;
  return (
    <div className="space-y-1">
      <Label className="text-xs">{label}</Label>
      <div className="flex items-center gap-2">
        <Input value={min ?? ''} onChange={(e) => onChange(clean(e.target.value), max)} placeholder="Min" inputMode="decimal" className="h-8" />
        <span className="text-muted-foreground">–</span>
        <Input value={max ?? ''} onChange={(e) => onChange(min, clean(e.target.value))} placeholder="Max" inputMode="decimal" className="h-8" />
      </div>
    </div>
  );
}

/** Popover container for less-used filters, showing how many are active. */
export function MoreFilters({ activeCount, onClear, children }: { activeCount: number; onClear: () => void; children: React.ReactNode }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className={cn('border-dashed', activeCount && 'border-solid')}>
          <Filter />
          More filters
          {activeCount > 0 && <span className="bg-primary/15 text-primary rounded px-1.5 text-[11px] font-semibold">{activeCount}</span>}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 space-y-3">
        {children}
        <div className="flex justify-end border-t pt-3">
          <Button variant="ghost" size="sm" onClick={onClear} disabled={!activeCount}>
            Clear these filters
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function ResetFiltersButton({ visible, onClick }: { visible: boolean; onClick: () => void }) {
  if (!visible) return null;
  return (
    <Button variant="ghost" size="sm" onClick={onClick}>
      Reset
      <X />
    </Button>
  );
}
