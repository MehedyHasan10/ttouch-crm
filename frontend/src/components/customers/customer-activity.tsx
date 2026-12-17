'use client';

import * as React from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, History, Loader2 } from 'lucide-react';
import { customerService } from '@/services/modules';
import { formatDateTime, formatNumber, formatRelative } from '@/lib/format';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { actionTone, customerKeys, fieldLabel } from './customer-utils';
import type { AuditLog } from '@/types/api';

const PAGE_SIZE = 20;

type FromTo = { from: unknown; to: unknown };

function isFromTo(v: unknown): v is FromTo {
  return typeof v === 'object' && v !== null && !Array.isArray(v) && 'from' in v && 'to' in v;
}

function display(v: unknown): string {
  if (v === null || v === undefined || v === '') return '(blank)';
  if (Array.isArray(v)) return v.length ? v.map(display).join(', ') : '(none)';
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

const titleCase = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' ');

/** Renders audit `changes`: {field: {from, to}} pairs as a readable list, anything else as labelled values. */
function ChangesView({ changes }: { changes: Record<string, unknown> }) {
  const entries = Object.entries(changes);
  const diffs = entries.filter((e): e is [string, FromTo] => isFromTo(e[1]));
  const other = entries.filter(([, v]) => !isFromTo(v));
  return (
    <div className="space-y-2">
      {diffs.length > 0 && (
        <ul className="space-y-1 text-xs">
          {diffs.map(([key, { from, to }]) => (
            <li key={key} className="grid grid-cols-[8rem_1fr] gap-2">
              <span className="text-muted-foreground">{fieldLabel(key)}</span>
              <span className="min-w-0 break-words">
                <span className="text-muted-foreground line-through decoration-1">{display(from)}</span>
                <span className="text-muted-foreground px-1.5">→</span>
                <span className="font-medium">{display(to)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {other.map(([key, value]) =>
        value !== null && typeof value === 'object' ? (
          <div key={key} className="space-y-1">
            <p className="text-muted-foreground text-xs">{fieldLabel(key)}</p>
            <pre className="bg-muted/60 scrollbar-thin max-h-56 overflow-auto rounded-md p-2 text-[11px] leading-relaxed">{JSON.stringify(value, null, 2)}</pre>
          </div>
        ) : (
          <p key={key} className="grid grid-cols-[8rem_1fr] gap-2 text-xs">
            <span className="text-muted-foreground">{fieldLabel(key)}</span>
            <span className="min-w-0 break-words">{display(value)}</span>
          </p>
        ),
      )}
    </div>
  );
}

function ActivityItem({ log }: { log: AuditLog }) {
  const [open, setOpen] = React.useState(false);
  const hasChanges = Boolean(log.changes && Object.keys(log.changes).length);
  return (
    <li className="group/item relative pb-5 pl-7 last:pb-0">
      <span className="bg-border absolute top-2 bottom-0 left-[7px] w-px group-last/item:hidden" aria-hidden />
      <span className="bg-background border-primary/60 absolute top-1.5 left-0 size-[15px] rounded-full border-2" aria-hidden />
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Badge variant={actionTone(log.action)}>{titleCase(log.action)}</Badge>
        <span className="text-muted-foreground text-xs">{log.entity}</span>
        <span className="text-muted-foreground ml-auto text-xs" title={formatDateTime(log.createdAt)}>
          {formatRelative(log.createdAt)}
        </span>
      </div>
      <p className="mt-1 text-sm break-words">{log.summary}</p>
      <p className="text-muted-foreground mt-0.5 text-xs">
        by {log.user?.name ?? 'System'} · {formatDateTime(log.createdAt)}
      </p>
      {hasChanges && (
        <div className="mt-1.5">
          <Button variant="ghost" size="xs" className="-ml-2" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
            {open ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
            {open ? 'Hide details' : 'Show details'}
          </Button>
          {open && (
            <div className="mt-1 rounded-md border p-3">
              <ChangesView changes={log.changes!} />
            </div>
          )}
        </div>
      )}
    </li>
  );
}

/** Audit trail for one customer and their orders/issues (Activity History tab). */
export function CustomerActivity({ customerRef }: { customerRef: string }) {
  const query = useInfiniteQuery({
    queryKey: customerKeys.activity(customerRef),
    queryFn: ({ pageParam }) => customerService.activity(customerRef, { page: pageParam, pageSize: PAGE_SIZE }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.meta.page < last.meta.totalPages ? last.meta.page + 1 : undefined),
  });
  const logs = query.data?.pages.flatMap((p) => p.data) ?? [];
  const total = query.data?.pages[0]?.meta.total ?? 0;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Activity history</CardTitle>
        <CardDescription>
          Changes to this customer and their orders and issues, newest first{total ? ` · ${formatNumber(total)} entries` : ''}.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {query.isLoading ? (
          <div className="space-y-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-14 w-full" />
            ))}
          </div>
        ) : logs.length === 0 ? (
          <div className="text-muted-foreground flex flex-col items-center gap-2 py-8 text-sm">
            <History className="size-8 opacity-40" />
            No activity recorded yet.
          </div>
        ) : (
          <>
            <ol>
              {logs.map((log) => (
                <ActivityItem key={log.id} log={log} />
              ))}
            </ol>
            <div className="mt-4 flex items-center justify-center gap-3 border-t pt-4">
              {query.hasNextPage ? (
                <Button variant="outline" size="sm" onClick={() => void query.fetchNextPage()} disabled={query.isFetchingNextPage}>
                  {query.isFetchingNextPage && <Loader2 className="animate-spin" />}
                  Load more
                </Button>
              ) : (
                <p className="text-muted-foreground text-xs">Showing all {formatNumber(logs.length)} entries</p>
              )}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
