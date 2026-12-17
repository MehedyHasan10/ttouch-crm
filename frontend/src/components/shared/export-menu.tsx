'use client';

import * as React from 'react';
import { toast } from 'react-toastify';
import { Download, FileSpreadsheet, FileText, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { errorMessage, type QueryParams } from '@/services/api-client';
import type { ExportFormat, ExportRequest, ExportScope } from '@/services/modules';
import { formatNumber } from '@/lib/format';

interface ExportMenuProps {
  onExport: (req: ExportRequest) => Promise<void>;
  /** Current list filters (search, sort, filter values). */
  filters: QueryParams;
  selectedIds: string[];
  filteredCount?: number;
  /** Visible column ids, in order, to limit the export to what's on screen. */
  visibleColumns?: string[];
}

export function ExportMenu({ onExport, filters, selectedIds, filteredCount, visibleColumns }: ExportMenuProps) {
  const [busy, setBusy] = React.useState(false);
  const run = async (scope: ExportScope, format: ExportFormat) => {
    setBusy(true);
    const id = toast.loading('Preparing export…');
    try {
      await onExport({ scope, format, filters, ids: scope === 'selected' ? selectedIds : undefined, columns: visibleColumns });
      toast.update(id, { render: 'Export downloaded', type: 'success', isLoading: false, autoClose: 3000 });
    } catch (e) {
      toast.update(id, { render: errorMessage(e), type: 'error', isLoading: false, autoClose: 5000 });
    } finally {
      setBusy(false);
    }
  };
  const item = (scope: ExportScope, label: string, disabled = false) => (
    <>
      <DropdownMenuLabel className="text-muted-foreground pt-2 text-xs font-medium">{label}</DropdownMenuLabel>
      <DropdownMenuItem disabled={disabled} onClick={() => run(scope, 'xlsx')}>
        <FileSpreadsheet /> Excel (.xlsx)
      </DropdownMenuItem>
      <DropdownMenuItem disabled={disabled} onClick={() => run(scope, 'csv')}>
        <FileText /> CSV (.csv)
      </DropdownMenuItem>
    </>
  );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" disabled={busy}>
          {busy ? <Loader2 className="animate-spin" /> : <Download />}
          Export
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        {item('filtered', `Current view${filteredCount !== undefined ? ` (${formatNumber(filteredCount)})` : ''}`)}
        <DropdownMenuSeparator />
        {item('selected', `Selected rows (${formatNumber(selectedIds.length)})`, selectedIds.length === 0)}
        <DropdownMenuSeparator />
        {item('all', 'All records')}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
