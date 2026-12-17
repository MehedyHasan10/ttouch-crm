'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Loader2, Search } from 'lucide-react';
import { customerService } from '@/services/modules';
import { useDebounce } from '@/hooks/use-debounce';
import { useAuth } from '@/providers/auth-provider';
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover';
import { Input } from '@/components/ui/input';

/** Header search: find a customer by Customer ID, phone (any format), name or invoice. */
export function GlobalSearch() {
  const router = useRouter();
  const { can } = useAuth();
  const [query, setQuery] = React.useState('');
  const [open, setOpen] = React.useState(false);
  const [active, setActive] = React.useState(0);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const debounced = useDebounce(query.trim(), 250);
  const enabled = can('customers.view') && debounced.length >= 2;
  const { data, isFetching } = useQuery({
    queryKey: ['global-search', debounced],
    queryFn: () => customerService.search(debounced).then((r) => r.data),
    enabled,
    staleTime: 10_000,
    meta: { silent: true },
  });
  const results = enabled ? (data ?? []) : [];

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (!can('customers.view')) return null;

  const go = (id: string) => {
    setOpen(false);
    setQuery('');
    router.push(`/customers/${id}`);
  };

  return (
    <Popover open={open && debounced.length >= 2} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <div className="relative w-full max-w-sm">
          <Search className="text-muted-foreground absolute top-1/2 left-2.5 size-4 -translate-y-1/2" />
          <Input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') setActive((a) => Math.min(a + 1, results.length - 1));
              else if (e.key === 'ArrowUp') setActive((a) => Math.max(a - 1, 0));
              else if (e.key === 'Enter' && results[active]) go(results[active].id);
              else if (e.key === 'Escape') setOpen(false);
            }}
            placeholder="Search customer, phone, invoice…"
            className="h-8 pr-12 pl-8 text-sm"
            aria-label="Search customers"
          />
          <kbd className="text-muted-foreground bg-muted pointer-events-none absolute top-1/2 right-2 hidden -translate-y-1/2 rounded border px-1.5 text-[10px] font-medium sm:block">
            Ctrl K
          </kbd>
        </div>
      </PopoverAnchor>
      <PopoverContent align="start" className="w-(--radix-popover-trigger-width) min-w-80 p-1" onOpenAutoFocus={(e) => e.preventDefault()}>
        {isFetching && !results.length ? (
          <div className="text-muted-foreground flex items-center gap-2 px-3 py-4 text-sm">
            <Loader2 className="size-4 animate-spin" /> Searching…
          </div>
        ) : results.length ? (
          <ul role="listbox">
            {results.map((c, i) => (
              <li key={c.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={i === active}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => go(c.id)}
                  className={`flex w-full items-center justify-between gap-3 rounded-sm px-3 py-2 text-left text-sm ${i === active ? 'bg-accent' : ''}`}
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{c.name}</span>
                    <span className="text-muted-foreground block text-xs">
                      {c.phone} · {c.district || 'No district'}
                    </span>
                  </span>
                  <span className="text-muted-foreground font-mono text-xs">{c.customerId}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground px-3 py-4 text-sm">No customers match “{debounced}”.</p>
        )}
      </PopoverContent>
    </Popover>
  );
}
