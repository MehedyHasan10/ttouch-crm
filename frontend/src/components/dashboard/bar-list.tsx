import { cn } from '@/lib/utils';

export interface BarListItem {
  name: string;
  value: number;
  /** Secondary text shown on the right (e.g. order count). */
  detail?: string;
}

/**
 * Ranked horizontal bars (one hue, magnitude). Each bar is labelled with its
 * name and value, so identity never relies on color.
 */
export function BarList({
  items,
  format,
  color = 'var(--chart-1)',
  emptyText = 'No data for this period',
  className,
}: {
  items: BarListItem[];
  format: (v: number) => string;
  color?: string;
  emptyText?: string;
  className?: string;
}) {
  const max = Math.max(...items.map((i) => i.value), 0);
  if (!items.length || max === 0) return <p className="text-muted-foreground py-6 text-center text-sm">{emptyText}</p>;
  return (
    <ul className={cn('flex flex-col gap-2.5', className)}>
      {items.map((item) => (
        <li key={item.name} className="group" title={`${item.name}: ${format(item.value)}${item.detail ? ` · ${item.detail}` : ''}`}>
          <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
            <span className="truncate">{item.name}</span>
            <span className="shrink-0 font-medium tabular">
              {format(item.value)}
              {item.detail && <span className="text-muted-foreground ml-1.5 text-xs font-normal">{item.detail}</span>}
            </span>
          </div>
          <div className="bg-muted h-2 overflow-hidden rounded-full">
            <div
              className="h-full rounded-full transition-[width] duration-500 group-hover:opacity-80"
              style={{ width: item.value > 0 ? `${Math.max((item.value / max) * 100, 1.5)}%` : 0, background: color }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}
