import * as React from 'react';
import { TrendingDown, TrendingUp, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Skeleton } from '@/components/ui/skeleton';

export function StatCard({
  label,
  value,
  icon: Icon,
  hint,
  change,
  loading,
  className,
}: {
  label: string;
  value: React.ReactNode;
  icon?: LucideIcon;
  hint?: React.ReactNode;
  /** Percentage change vs. previous period; null = no comparison available. */
  change?: number | null;
  loading?: boolean;
  className?: string;
}) {
  return (
    <div className={cn('bg-card flex flex-col gap-2 rounded-xl border p-4 shadow-xs', className)}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-muted-foreground text-sm font-medium">{label}</p>
        {Icon && (
          <span className="bg-primary/10 text-primary flex size-8 items-center justify-center rounded-lg">
            <Icon className="size-4" />
          </span>
        )}
      </div>
      {loading ? <Skeleton className="h-7 w-28" /> : <p className="text-2xl font-semibold tracking-tight tabular">{value}</p>}
      {(hint || change !== undefined) && (
        <div className="text-muted-foreground flex items-center gap-2 text-xs">
          {change !== undefined && change !== null && (
            <span className={cn('inline-flex items-center gap-0.5 font-medium', change >= 0 ? 'text-success' : 'text-destructive')}>
              {change >= 0 ? <TrendingUp className="size-3.5" /> : <TrendingDown className="size-3.5" />}
              {change > 0 ? '+' : ''}
              {change}%
            </span>
          )}
          {hint}
        </div>
      )}
    </div>
  );
}
