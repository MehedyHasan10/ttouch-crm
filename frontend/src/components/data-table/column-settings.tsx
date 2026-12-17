'use client';

import * as React from 'react';
import type { Table } from '@tanstack/react-table';
import { ArrowDown, ArrowUp, Columns3, Pin, PinOff, RotateCcw } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Hint } from '@/components/ui/tooltip';

const SYSTEM_COLUMNS = new Set(['__select', '__index', 'actions']);

/** Show/hide, freeze and reorder columns. Preferences are saved per browser. */
export function ColumnSettings<TData>({ table, onReset }: { table: Table<TData>; onReset: () => void }) {
  const columns = table.getAllLeafColumns().filter((c) => !SYSTEM_COLUMNS.has(c.id));
  const order = table.getState().columnOrder.length ? table.getState().columnOrder : table.getAllLeafColumns().map((c) => c.id);
  const ordered = [...columns].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  const hiddenCount = columns.filter((c) => !c.getIsVisible()).length;

  const move = (id: string, delta: number) => {
    const ids = [...order];
    const from = ids.indexOf(id);
    // Skip over system columns so they stay at the edges.
    let to = from + delta;
    while (ids[to] && SYSTEM_COLUMNS.has(ids[to])) to += delta;
    if (to < 0 || to >= ids.length) return;
    ids.splice(from, 1);
    ids.splice(to, 0, id);
    table.setColumnOrder(ids);
  };

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm">
          <Columns3 />
          Columns
          {hiddenCount > 0 && <span className="bg-primary/15 text-primary rounded px-1.5 text-[11px] font-semibold">{hiddenCount} hidden</span>}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="flex items-center justify-between border-b px-3 py-2">
          <p className="text-sm font-medium">Columns</p>
          <div className="flex gap-1">
            <Button variant="ghost" size="xs" onClick={() => table.toggleAllColumnsVisible(true)}>
              Show all
            </Button>
            <Button variant="ghost" size="xs" onClick={onReset}>
              <RotateCcw className="size-3" /> Reset
            </Button>
          </div>
        </div>
        <ul className="max-h-[min(60vh,420px)] overflow-y-auto p-1">
          {ordered.map((column, i) => {
            const label = column.columnDef.meta?.label ?? column.id;
            const pinned = column.getIsPinned() === 'left';
            return (
              <li key={column.id} className="hover:bg-muted/60 flex items-center gap-2 rounded-sm px-2 py-1">
                <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-sm">
                  <Checkbox checked={column.getIsVisible()} disabled={!column.getCanHide()} onCheckedChange={(v) => column.toggleVisibility(v === true)} />
                  <span className="truncate">{label}</span>
                </label>
                <Hint label={pinned ? 'Unfreeze column' : 'Freeze column (keep visible while scrolling)'}>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    className={cn(pinned && 'text-primary')}
                    onClick={() => column.pin(pinned ? false : 'left')}
                    disabled={!column.getCanPin()}
                    aria-label={pinned ? `Unfreeze ${label}` : `Freeze ${label}`}
                  >
                    {pinned ? <PinOff className="size-3.5" /> : <Pin className="size-3.5" />}
                  </Button>
                </Hint>
                <Button variant="ghost" size="icon-xs" onClick={() => move(column.id, -1)} disabled={i === 0} aria-label={`Move ${label} left`}>
                  <ArrowUp className="size-3.5" />
                </Button>
                <Button variant="ghost" size="icon-xs" onClick={() => move(column.id, 1)} disabled={i === ordered.length - 1} aria-label={`Move ${label} right`}>
                  <ArrowDown className="size-3.5" />
                </Button>
              </li>
            );
          })}
        </ul>
        <p className="text-muted-foreground border-t px-3 py-2 text-xs">Drag a header edge to resize. Frozen columns stay visible when scrolling sideways.</p>
      </PopoverContent>
    </Popover>
  );
}
