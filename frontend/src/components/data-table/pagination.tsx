'use client';

import * as React from 'react';
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react';
import { PAGE_SIZES } from '@/lib/constants';
import { formatNumber } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { PageMeta } from '@/types/api';

interface Props {
  meta?: PageMeta;
  page: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
}

export function DataTablePagination({ meta, page, pageSize, onPageChange, onPageSizeChange }: Props) {
  const total = meta?.total ?? 0;
  const totalPages = meta?.totalPages ?? 1;
  const [pageInput, setPageInput] = React.useState(String(page));
  const [customSize, setCustomSize] = React.useState(false);
  const [sizeInput, setSizeInput] = React.useState(String(pageSize));

  React.useEffect(() => setPageInput(String(page)), [page]);

  // Clamp when the result set shrinks (e.g. after filtering or deleting).
  React.useEffect(() => {
    if (meta && page > meta.totalPages) onPageChange(meta.totalPages);
  }, [meta, page, onPageChange]);

  const goTo = () => {
    const n = Math.floor(Number(pageInput));
    if (Number.isFinite(n) && n >= 1 && n <= totalPages) onPageChange(n);
    else setPageInput(String(page));
  };

  const applyCustomSize = () => {
    const n = Math.floor(Number(sizeInput));
    if (Number.isFinite(n) && n >= 1 && n <= 500) {
      onPageSizeChange(n);
      setCustomSize(false);
    } else setSizeInput(String(pageSize));
  };

  const from = total ? (page - 1) * pageSize + 1 : 0;
  const to = Math.min(page * pageSize, total);
  const sizeOptions = PAGE_SIZES.includes(pageSize) ? PAGE_SIZES : [...PAGE_SIZES, pageSize].sort((a, b) => a - b);

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-1 text-sm">
      <p className="text-muted-foreground tabular">
        {total ? (
          <>
            Showing <span className="text-foreground font-medium">{formatNumber(from)}</span>–<span className="text-foreground font-medium">{formatNumber(to)}</span> of{' '}
            <span className="text-foreground font-medium">{formatNumber(total)}</span>
          </>
        ) : (
          'No records'
        )}
      </p>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <div className="flex items-center gap-2">
          <span className="text-muted-foreground whitespace-nowrap">Rows per page</span>
          {customSize ? (
            <Input
              autoFocus
              value={sizeInput}
              onChange={(e) => setSizeInput(e.target.value.replace(/\D/g, ''))}
              onBlur={applyCustomSize}
              onKeyDown={(e) => e.key === 'Enter' && applyCustomSize()}
              className="h-8 w-20 text-center"
              aria-label="Custom page size (1–500)"
              placeholder="1–500"
            />
          ) : (
            <Select
              value={String(pageSize)}
              onValueChange={(v) => {
                if (v === 'custom') {
                  setSizeInput(String(pageSize));
                  setCustomSize(true);
                } else onPageSizeChange(Number(v));
              }}
            >
              <SelectTrigger size="sm" className="w-20">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {sizeOptions.map((s) => (
                  <SelectItem key={s} value={String(s)}>
                    {s}
                  </SelectItem>
                ))}
                <SelectItem value="custom">Custom…</SelectItem>
              </SelectContent>
            </Select>
          )}
        </div>
        <div className="flex items-center gap-2">
          <span className="text-muted-foreground">Page</span>
          <Input
            value={pageInput}
            onChange={(e) => setPageInput(e.target.value.replace(/\D/g, ''))}
            onBlur={goTo}
            onKeyDown={(e) => e.key === 'Enter' && goTo()}
            className="h-8 w-16 text-center tabular"
            aria-label="Go to page"
          />
          <span className="text-muted-foreground whitespace-nowrap">of {formatNumber(totalPages)}</span>
        </div>
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon-sm" onClick={() => onPageChange(1)} disabled={page <= 1} aria-label="First page">
            <ChevronsLeft />
          </Button>
          <Button variant="outline" size="icon-sm" onClick={() => onPageChange(page - 1)} disabled={page <= 1} aria-label="Previous page">
            <ChevronLeft />
          </Button>
          <Button variant="outline" size="icon-sm" onClick={() => onPageChange(page + 1)} disabled={page >= totalPages} aria-label="Next page">
            <ChevronRight />
          </Button>
          <Button variant="outline" size="icon-sm" onClick={() => onPageChange(totalPages)} disabled={page >= totalPages} aria-label="Last page">
            <ChevronsRight />
          </Button>
        </div>
      </div>
    </div>
  );
}
