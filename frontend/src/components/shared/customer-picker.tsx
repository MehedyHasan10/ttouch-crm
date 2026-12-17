'use client';

import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, ChevronsUpDown, Loader2, Search, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { customerService } from '@/services/modules';
import { useDebounce } from '@/hooks/use-debounce';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { Customer } from '@/types/api';

export interface PickedCustomer {
  id: string;
  customerId: string;
  name: string;
  phone: string;
}

/**
 * Searchable customer selector (by phone in any format, Customer ID, name or invoice).
 */
export function CustomerPicker({
  value,
  onChange,
  placeholder = 'Search by phone, Customer ID or name',
  invalid,
  disabled,
}: {
  value: PickedCustomer | null;
  onChange: (customer: PickedCustomer | null) => void;
  placeholder?: string;
  invalid?: boolean;
  disabled?: boolean;
}) {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState('');
  const debounced = useDebounce(query.trim(), 250);
  const { data, isFetching } = useQuery({
    queryKey: ['customer-picker', debounced],
    queryFn: () => customerService.search(debounced).then((r) => r.data),
    enabled: open && debounced.length >= 2,
    staleTime: 10_000,
  });
  const results: Customer[] = debounced.length >= 2 ? (data ?? []) : [];

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-invalid={invalid}
          disabled={disabled}
          className={cn('h-9 w-full justify-between px-3 font-normal', !value && 'text-muted-foreground')}
        >
          {value ? (
            <span className="flex min-w-0 items-center gap-2">
              <span className="truncate font-medium">{value.name}</span>
              <span className="text-muted-foreground truncate text-xs">
                {value.customerId} · {value.phone}
              </span>
            </span>
          ) : (
            <span className="truncate">{placeholder}</span>
          )}
          <span className="flex items-center gap-1">
            {value && !disabled && (
              <X
                className="size-4 opacity-60 hover:opacity-100"
                onClick={(e) => {
                  e.stopPropagation();
                  onChange(null);
                }}
              />
            )}
            <ChevronsUpDown className="size-4 opacity-50" />
          </span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-(--radix-popover-trigger-width) min-w-72 p-0">
        <div className="relative border-b p-2">
          <Search className="text-muted-foreground absolute top-1/2 left-4 size-4 -translate-y-1/2" />
          <Input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder={placeholder} className="h-8 pl-8" />
        </div>
        <ul className="max-h-64 overflow-y-auto p-1">
          {debounced.length < 2 ? (
            <li className="text-muted-foreground px-3 py-3 text-sm">Type at least 2 characters</li>
          ) : isFetching && !results.length ? (
            <li className="text-muted-foreground flex items-center gap-2 px-3 py-3 text-sm">
              <Loader2 className="size-4 animate-spin" /> Searching…
            </li>
          ) : results.length === 0 ? (
            <li className="text-muted-foreground px-3 py-3 text-sm">No customers found</li>
          ) : (
            results.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => {
                    onChange({ id: c.id, customerId: c.customerId, name: c.name, phone: c.phone });
                    setOpen(false);
                    setQuery('');
                  }}
                  className="hover:bg-accent flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm"
                >
                  <Check className={cn('size-4', value?.id === c.id ? 'opacity-100' : 'opacity-0')} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{c.name}</span>
                    <span className="text-muted-foreground block truncate text-xs">
                      {c.phone} · {c.address || c.district || 'No address'}
                    </span>
                  </span>
                  <span className="text-muted-foreground font-mono text-xs">{c.customerId}</span>
                </button>
              </li>
            ))
          )}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
