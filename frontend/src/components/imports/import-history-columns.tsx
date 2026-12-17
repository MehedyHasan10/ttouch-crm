'use client';

import Link from 'next/link';
import type { ColumnDef } from '@tanstack/react-table';
import { ArrowRight, FileSpreadsheet, FileText } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatDateTime, formatNumber, formatRelative } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { ImportStatusBadge } from '@/components/shared/badges';
import { formatDuration, MODE_LABEL } from './import-meta';
import type { ImportBatch, ImportRowStatus } from '@/types/api';

function countColumn(id: string, status: ImportRowStatus, label: string, alertClass?: string): ColumnDef<ImportBatch, unknown> {
  return {
    id,
    header: label,
    size: 92,
    enableSorting: false,
    meta: { label, align: 'right' },
    cell: ({ row }) => {
      const n = row.original.counts[status];
      return <span className={cn(n === 0 ? 'text-muted-foreground' : alertClass)}>{formatNumber(n)}</span>;
    },
  };
}

/** Import history columns. The API lists newest first and has no sort parameter, so nothing is sortable. */
export function importHistoryColumns(): ColumnDef<ImportBatch, unknown>[] {
  return [
    {
      id: 'fileName',
      accessorKey: 'fileName',
      header: 'File',
      size: 240,
      enableSorting: false,
      meta: { label: 'File' },
      cell: ({ row }) => {
        const Icon = /\.csv$/i.test(row.original.fileName) ? FileText : FileSpreadsheet;
        return (
          <Link href={`/imports/${row.original.id}`} className="text-primary inline-flex max-w-full items-center gap-1.5 font-medium hover:underline" title={row.original.fileName}>
            <Icon className="size-4 shrink-0" />
            <span className="truncate">{row.original.fileName}</span>
          </Link>
        );
      },
    },
    { id: 'module', accessorKey: 'moduleTitle', header: 'Module', size: 110, enableSorting: false, meta: { label: 'Module' } },
    {
      id: 'mode',
      header: 'Mode',
      size: 120,
      enableSorting: false,
      meta: { label: 'Mode' },
      cell: ({ row }) => (row.original.mode ? MODE_LABEL[row.original.mode] : <span className="text-muted-foreground">—</span>),
    },
    {
      id: 'status',
      header: 'Status',
      size: 190,
      enableSorting: false,
      meta: { label: 'Status' },
      cell: ({ row }) => {
        const b = row.original;
        const pct = b.totalRows ? Math.round((b.processedRows / b.totalRows) * 100) : 0;
        return (
          <span className="flex items-center gap-2">
            <ImportStatusBadge status={b.status} />
            {b.status === 'PROCESSING' && <span className="text-muted-foreground text-xs tabular">{pct}%</span>}
          </span>
        );
      },
    },
    {
      id: 'rows',
      header: 'Rows',
      size: 100,
      enableSorting: false,
      meta: { label: 'Rows', align: 'right' },
      cell: ({ row }) =>
        row.original.status === 'PROCESSING' ? (
          <span title="Processed / total">
            {formatNumber(row.original.processedRows)}/{formatNumber(row.original.totalRows)}
          </span>
        ) : (
          formatNumber(row.original.totalRows)
        ),
    },
    countColumn('created', 'CREATED', 'Created', 'text-success font-medium'),
    countColumn('updated', 'UPDATED', 'Updated', 'text-primary font-medium'),
    countColumn('skipped', 'SKIPPED', 'Skipped'),
    countColumn('conflicts', 'CONFLICT', 'Conflicts', 'font-semibold text-amber-700 dark:text-warning'),
    countColumn('errors', 'ERROR', 'Errors', 'text-destructive font-semibold'),
    { id: 'user', header: 'Uploaded by', size: 150, enableSorting: false, meta: { label: 'Uploaded by' }, cell: ({ row }) => row.original.user?.name ?? '—' },
    {
      id: 'startedAt',
      header: 'Started',
      size: 160,
      enableSorting: false,
      meta: { label: 'Started' },
      cell: ({ row }) => {
        const at = row.original.startedAt ?? row.original.createdAt;
        return (
          <span className="tabular" title={formatRelative(at)}>
            {formatDateTime(at)}
          </span>
        );
      },
    },
    {
      id: 'completedAt',
      header: 'Completed',
      size: 160,
      enableSorting: false,
      meta: { label: 'Completed' },
      cell: ({ row }) =>
        row.original.completedAt ? (
          <span className="tabular" title={`Took ${formatDuration(row.original.startedAt, row.original.completedAt)}`}>
            {formatDateTime(row.original.completedAt)}
          </span>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    {
      id: 'actions',
      size: 48,
      enableResizing: false,
      enableHiding: false,
      enableSorting: false,
      header: () => <span className="sr-only">Actions</span>,
      cell: ({ row }) => (
        <Button variant="ghost" size="icon-xs" asChild>
          <Link href={`/imports/${row.original.id}`} aria-label={`Details for ${row.original.fileName}`}>
            <ArrowRight />
          </Link>
        </Button>
      ),
    },
  ];
}
