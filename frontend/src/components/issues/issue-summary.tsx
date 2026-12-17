'use client';

import { cn } from '@/lib/utils';
import { formatNumber } from '@/lib/format';
import { ISSUE_PRIORITY, ISSUE_STATUS } from '@/lib/constants';
import { Skeleton } from '@/components/ui/skeleton';
import type { IssuePriority, IssueStatus, IssuesSummary } from '@/types/api';

const STATUSES: IssueStatus[] = ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'];
const PRIORITIES: IssuePriority[] = ['URGENT', 'HIGH', 'MEDIUM', 'LOW'];

const STATUS_DOT: Record<IssueStatus, string> = {
  OPEN: 'bg-warning',
  IN_PROGRESS: 'bg-primary',
  RESOLVED: 'bg-success',
  CLOSED: 'bg-muted-foreground/50',
};

const PRIORITY_BAR: Record<IssuePriority, string> = {
  URGENT: 'bg-destructive',
  HIGH: 'bg-warning',
  MEDIUM: 'bg-primary/60',
  LOW: 'bg-muted-foreground/40',
};

const pct = (n: number, total: number) => (total ? Math.round((n / total) * 100) : 0);

function SummaryButton({
  label,
  count,
  hint,
  dot,
  active,
  loading,
  onClick,
}: {
  label: string;
  count: number;
  hint: string;
  dot?: string;
  active: boolean;
  loading: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'bg-card hover:border-primary/50 focus-visible:ring-ring/50 flex flex-col gap-1 rounded-xl border p-3 text-left shadow-xs transition-colors outline-none focus-visible:ring-[3px]',
        active && 'border-primary ring-primary/25 ring-2',
      )}
    >
      <span className="text-muted-foreground flex items-center gap-1.5 text-sm font-medium">
        {dot && <span className={cn('size-2 rounded-full', dot)} />}
        {label}
      </span>
      {loading ? <Skeleton className="h-7 w-14" /> : <span className="text-2xl font-semibold tracking-tight tabular">{formatNumber(count)}</span>}
      <span className="text-muted-foreground text-xs">{hint}</span>
    </button>
  );
}

/**
 * Status cards (click to filter by that status) and a priority breakdown for
 * the issues matching the current filters. Counts ignore the status filter.
 */
export function IssueSummaryPanel({
  summary,
  loading,
  status,
  priority,
  onStatusChange,
  onPriorityChange,
}: {
  summary?: IssuesSummary;
  loading?: boolean;
  status: string[];
  priority: string[];
  onStatusChange: (status: string[]) => void;
  onPriorityChange: (priority: string[]) => void;
}) {
  const busy = Boolean(loading || !summary);
  const total = summary?.total ?? 0;
  const only = (list: string[], v: string) => list.length === 1 && list[0] === v;

  return (
    <div className="grid gap-3 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <SummaryButton
          label="Total"
          count={total}
          hint={`${formatNumber(summary?.open ?? 0)} unresolved`}
          active={status.length === 0}
          loading={busy}
          onClick={() => onStatusChange([])}
        />
        {STATUSES.map((s) => {
          const count = summary?.byStatus[s] ?? 0;
          return (
            <SummaryButton
              key={s}
              label={ISSUE_STATUS[s].label}
              count={count}
              hint={`${pct(count, total)}% of total`}
              dot={STATUS_DOT[s]}
              active={status.includes(s)}
              loading={busy}
              onClick={() => onStatusChange(only(status, s) ? [] : [s])}
            />
          );
        })}
      </div>

      <div className="bg-card flex flex-col gap-2.5 rounded-xl border p-3 shadow-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="text-muted-foreground text-sm font-medium">By priority</span>
          {priority.length > 0 && (
            <button type="button" onClick={() => onPriorityChange([])} className="text-primary text-xs hover:underline">
              Show all
            </button>
          )}
        </div>
        {busy ? (
          <Skeleton className="h-2 w-full rounded-full" />
        ) : (
          <div className="bg-muted flex h-2 w-full overflow-hidden rounded-full" role="img" aria-label="Issues by priority">
            {PRIORITIES.map((p) => {
              const count = summary?.byPriority[p] ?? 0;
              return count ? <span key={p} className={PRIORITY_BAR[p]} style={{ width: `${pct(count, total)}%` }} title={`${ISSUE_PRIORITY[p].label}: ${count}`} /> : null;
            })}
          </div>
        )}
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
          {PRIORITIES.map((p) => {
            const count = summary?.byPriority[p] ?? 0;
            const active = priority.includes(p);
            return (
              <button
                key={p}
                type="button"
                aria-pressed={active}
                onClick={() => onPriorityChange(only(priority, p) ? [] : [p])}
                className={cn(
                  'hover:bg-accent flex items-center justify-between gap-2 rounded-md border px-2 py-1.5 text-sm transition-colors',
                  active && 'border-primary bg-primary/8',
                )}
              >
                <span className="flex items-center gap-1.5">
                  <span className={cn('size-2 rounded-full', PRIORITY_BAR[p])} />
                  {ISSUE_PRIORITY[p].label}
                </span>
                <span className="font-semibold tabular">{busy ? '–' : formatNumber(count)}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
