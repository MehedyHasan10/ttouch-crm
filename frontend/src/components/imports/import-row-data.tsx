'use client';

import { TableProperties } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

/** Header patterns for the values that identify a row, in display order. */
const KEY_FIELDS: { label: string; pattern: RegExp }[] = [
  { label: 'Invoice', pattern: /invoice|^inv\b|^order\s*(id|no|number)$|^memo\s*no$/i },
  { label: 'Customer ID', pattern: /customer\s*(id|code|no)|^cid$|client\s*id/i },
  { label: 'Phone', pattern: /phone|mobile|contact|^cell|^phn/i },
  { label: 'Name', pattern: /^(customer\s*|client\s*|full\s*)?name$/i },
];

/** Picks Invoice / Customer ID / Phone / Name from the original columns when present and non-blank. */
export function keyValues(data: Record<string, string>): { label: string; value: string }[] {
  const entries = Object.entries(data ?? {});
  const out: { label: string; value: string }[] = [];
  const used = new Set<string>();
  for (const f of KEY_FIELDS) {
    const hit = entries.find(([header, value]) => !used.has(header) && f.pattern.test(header.trim()) && String(value ?? '').trim());
    if (hit) {
      used.add(hit[0]);
      out.push({ label: f.label, value: String(hit[1]).trim() });
    }
  }
  return out;
}

export function RowKeyValues({ data }: { data: Record<string, string> }) {
  const values = keyValues(data);
  if (!values.length) return <span className="text-muted-foreground">—</span>;
  return (
    <span className="flex min-w-0 items-center gap-3 overflow-hidden">
      {values.map((v) => (
        <span key={v.label} className="min-w-0 truncate text-xs" title={`${v.label}: ${v.value}`}>
          <span className="text-muted-foreground">{v.label}</span> <span className={v.label === 'Name' ? '' : 'font-mono'}>{v.value}</span>
        </span>
      ))}
    </span>
  );
}

/** Popover listing every original column of an uploaded row. */
export function RowDataPopover({ rowNumber, data }: { rowNumber: number; data: Record<string, string> }) {
  const entries = Object.entries(data ?? {});
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="xs" aria-label={`View original row ${rowNumber}`}>
          <TableProperties /> View row
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <p className="border-b px-3 py-2 text-sm font-medium">Row {rowNumber} as uploaded</p>
        <dl className="scrollbar-thin max-h-80 overflow-y-auto px-3 py-2 text-sm">
          {entries.length === 0 && <p className="text-muted-foreground py-2 text-center">No data stored</p>}
          {entries.map(([header, value]) => (
            <div key={header} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-2 border-b py-1.5 last:border-0">
              <dt className="text-muted-foreground truncate text-xs" title={header}>
                {header}
              </dt>
              <dd className="text-xs break-words">{String(value ?? '').trim() || <span className="text-muted-foreground">—</span>}</dd>
            </div>
          ))}
        </dl>
      </PopoverContent>
    </Popover>
  );
}
