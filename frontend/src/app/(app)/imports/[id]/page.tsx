'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { toast } from 'react-toastify';
import { ArrowLeft, Download, FileSpreadsheet, FileText, Loader2, TriangleAlert, Upload, UserRound } from 'lucide-react';
import { importService, type ExportFormat } from '@/services/modules';
import { errorMessage } from '@/services/api-client';
import { useAuth } from '@/providers/auth-provider';
import { useTableState } from '@/hooks/use-table-state';
import { IMPORT_ROW_STATUS } from '@/lib/constants';
import { formatDateTime, formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { DataTable } from '@/components/data-table/data-table';
import { PageHeader } from '@/components/shared/page-header';
import { DetailList } from '@/components/shared/form-field';
import { ImportRowStatusBadge, ImportStatusBadge } from '@/components/shared/badges';
import { ImportWizard } from '@/components/shared/import-wizard';
import { NoAccess } from '@/components/admin/no-access';
import { formatDuration, IMPORT_MODULES, MODE_LABEL } from '@/components/imports/import-meta';
import { RowDataPopover, RowKeyValues } from '@/components/imports/import-row-data';
import type { ImportBatch, ImportRowResult, ImportRowStatus } from '@/types/api';

type RowFilter = 'ALL' | 'ATTENTION' | ImportRowStatus;

const STATUSES: ImportRowStatus[] = ['CREATED', 'UPDATED', 'SKIPPED', 'CONFLICT', 'ERROR'];

const filterParam = (f: RowFilter) => (f === 'ALL' ? undefined : f === 'ATTENTION' ? 'ERROR,CONFLICT' : f);

function DownloadButton({ label, count, disabled, onDownload }: { label: string; count: number; disabled?: boolean; onDownload: (format: ExportFormat) => Promise<void> }) {
  const [busy, setBusy] = React.useState(false);
  const run = async (format: ExportFormat) => {
    setBusy(true);
    const id = toast.loading('Preparing file…');
    try {
      await onDownload(format);
      toast.update(id, { render: 'File downloaded', type: 'success', isLoading: false, autoClose: 3000 });
    } catch (e) {
      toast.update(id, { render: errorMessage(e), type: 'error', isLoading: false, autoClose: 5000 });
    } finally {
      setBusy(false);
    }
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" disabled={busy || disabled}>
          {busy ? <Loader2 className="animate-spin" /> : <Download />}
          {label}
          <span className="text-muted-foreground tabular">({formatNumber(count)})</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={() => void run('xlsx')}>
          <FileSpreadsheet /> Excel (.xlsx)
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => void run('csv')}>
          <FileText /> CSV (.csv)
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export default function ImportDetailsPage() {
  const { id } = useParams<{ id: string }>();
  const { can } = useAuth();
  const queryClient = useQueryClient();
  const allowed = can('imports.view', 'main.import', 'customers.import', 'sales.import', 'issues.import');
  const table = useTableState({ id: 'import-rows', defaultPageSize: 50 });
  const [filter, setFilter] = React.useState<RowFilter>('ALL');
  const [wizardOpen, setWizardOpen] = React.useState(false);

  const batchQuery = useQuery({
    queryKey: ['import-batch', id],
    queryFn: () => importService.get(id).then((r) => r.data),
    enabled: allowed && Boolean(id),
    refetchInterval: (q) => (q.state.data?.status === 'PROCESSING' ? 1500 : false),
  });
  const batch: ImportBatch | undefined = batchQuery.data;
  const processing = batch?.status === 'PROCESSING';

  const rowsQuery = useQuery({
    queryKey: ['import-rows', id, table.query.page, table.query.pageSize, filter],
    queryFn: () => importService.rows(id, { page: table.query.page, pageSize: table.query.pageSize, status: filterParam(filter) }),
    enabled: allowed && Boolean(id) && Boolean(batch),
    placeholderData: keepPreviousData,
    refetchInterval: processing ? 3000 : false,
  });

  // Refresh rows and history once a running import finishes.
  const previousStatus = React.useRef(batch?.status);
  React.useEffect(() => {
    if (previousStatus.current === 'PROCESSING' && batch && batch.status !== 'PROCESSING') {
      void queryClient.invalidateQueries({ queryKey: ['import-rows', id] });
      void queryClient.invalidateQueries({ queryKey: ['imports'] });
    }
    previousStatus.current = batch?.status;
  }, [batch, id, queryClient]);

  const columns = React.useMemo<ColumnDef<ImportRowResult, unknown>[]>(
    () => [
      {
        id: 'rowNumber',
        accessorKey: 'rowNumber',
        header: 'Row #',
        size: 76,
        enableSorting: false,
        meta: { label: 'Row #', align: 'right' },
        cell: ({ row }) => <span className="text-muted-foreground">{formatNumber(row.original.rowNumber)}</span>,
      },
      {
        id: 'status',
        header: 'Status',
        size: 110,
        enableSorting: false,
        meta: { label: 'Status' },
        cell: ({ row }) => <ImportRowStatusBadge status={row.original.status} />,
      },
      {
        id: 'message',
        accessorKey: 'message',
        header: 'Message',
        size: 440,
        enableSorting: false,
        meta: { label: 'Message' },
        cell: ({ row }) => <span title={row.original.message}>{row.original.message || <span className="text-muted-foreground">—</span>}</span>,
      },
      {
        id: 'record',
        header: 'Record',
        size: 340,
        enableSorting: false,
        meta: { label: 'Record (key values)' },
        cell: ({ row }) => <RowKeyValues data={row.original.data} />,
      },
      {
        id: 'actions',
        size: 150,
        enableResizing: false,
        enableHiding: false,
        enableSorting: false,
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => (
          <span className="flex items-center justify-end gap-0.5">
            {batch?.module === 'customers' && row.original.entityId && (
              <Button variant="ghost" size="icon-xs" asChild>
                <Link href={`/customers/${row.original.entityId}`} aria-label="Open customer profile" title="Open customer profile">
                  <UserRound />
                </Link>
              </Button>
            )}
            <RowDataPopover rowNumber={row.original.rowNumber} data={row.original.data} />
          </span>
        ),
      },
    ],
    [batch?.module],
  );

  if (!allowed) return <NoAccess title="Import details" permission="imports.view" />;

  if (batchQuery.isError && !batch) {
    return (
      <>
        <PageHeader title="Import details" />
        <Card className="mx-auto w-full max-w-lg">
          <CardContent className="flex flex-col items-center gap-3 py-6 text-center">
            <p className="font-semibold">Import not found</p>
            <p className="text-muted-foreground text-sm">{errorMessage(batchQuery.error)}</p>
            <Button variant="outline" asChild>
              <Link href="/imports">
                <ArrowLeft /> Back to Bulk Upload
              </Link>
            </Button>
          </CardContent>
        </Card>
      </>
    );
  }

  const moduleMeta = batch ? IMPORT_MODULES.find((m) => m.key === batch.module) : undefined;
  const attention = batch ? batch.counts.CONFLICT + batch.counts.ERROR : 0;
  const pct = batch && batch.totalRows ? Math.round((batch.processedRows / batch.totalRows) * 100) : 0;
  const choose = (f: RowFilter) => {
    setFilter((current) => (current === f && f !== 'ALL' ? 'ALL' : f));
    table.setPage(1);
  };

  const cards: { key: RowFilter; label: string; value: number; className?: string }[] = batch
    ? [
        { key: 'ALL', label: 'All rows', value: batch.processedRows },
        ...STATUSES.map((s) => ({
          key: s as RowFilter,
          label: IMPORT_ROW_STATUS[s].label,
          value: batch.counts[s],
          className:
            batch.counts[s] > 0
              ? s === 'ERROR'
                ? 'text-destructive'
                : s === 'CONFLICT'
                  ? 'text-amber-700 dark:text-warning'
                  : s === 'CREATED'
                    ? 'text-success'
                    : undefined
              : undefined,
        })),
      ]
    : [];

  return (
    <>
      <PageHeader
        title={
          batch ? (
            <span className="flex flex-wrap items-center gap-2">
              <span className="break-all">{batch.fileName}</span>
              <ImportStatusBadge status={batch.status} />
            </span>
          ) : (
            <Skeleton className="h-7 w-64" />
          )
        }
        description={batch ? `${batch.moduleTitle} import${batch.mode ? ` · ${MODE_LABEL[batch.mode]} mode` : ''} · uploaded by ${batch.user?.name ?? 'unknown'}` : 'Loading import…'}
        actions={
          <>
            <Button variant="ghost" size="sm" asChild>
              <Link href="/imports">
                <ArrowLeft /> Bulk Upload
              </Link>
            </Button>
            {batch && moduleMeta && can(moduleMeta.permission) && !processing && (
              <Button variant="outline" size="sm" onClick={() => setWizardOpen(true)}>
                <Upload /> Upload corrected file
              </Button>
            )}
            {batch && (
              <>
                <DownloadButton
                  label="Rows needing attention"
                  count={attention}
                  disabled={attention === 0 || processing}
                  onDownload={(format) => importService.exportRows(batch.id, 'ERROR,CONFLICT', format)}
                />
                <DownloadButton label="All rows" count={batch.processedRows} disabled={batch.processedRows === 0} onDownload={(format) => importService.exportRows(batch.id, '', format)} />
              </>
            )}
          </>
        }
      />

      {batchQuery.isLoading || !batch ? (
        <Skeleton className="h-36 w-full rounded-xl" />
      ) : (
        <>
          <Card className="gap-4">
            <CardContent className="space-y-4">
              <DetailList
                className="sm:grid-cols-3 lg:grid-cols-5"
                items={[
                  { label: 'Module', value: batch.moduleTitle },
                  { label: 'Mode', value: batch.mode ? MODE_LABEL[batch.mode] : '' },
                  { label: 'Status', value: <ImportStatusBadge status={batch.status} /> },
                  { label: 'Uploaded by', value: batch.user?.name },
                  { label: 'Rows in file', value: formatNumber(batch.totalRows) },
                  { label: 'Uploaded', value: formatDateTime(batch.createdAt) },
                  { label: 'Started', value: formatDateTime(batch.startedAt) },
                  { label: 'Completed', value: batch.completedAt ? formatDateTime(batch.completedAt) : processing ? 'Running…' : '' },
                  { label: 'Duration', value: formatDuration(batch.startedAt, batch.completedAt) },
                ]}
              />
              {processing && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-sm">
                    <span className="flex items-center gap-2 font-medium">
                      <Loader2 className="text-primary size-4 animate-spin" /> Importing…
                    </span>
                    <span className="text-muted-foreground tabular">
                      {formatNumber(batch.processedRows)} of {formatNumber(batch.totalRows)} rows · {pct}%
                    </span>
                  </div>
                  <div className="bg-muted h-2 overflow-hidden rounded-full" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
                    <div className="bg-primary h-full rounded-full transition-all" style={{ width: `${Math.max(pct, 2)}%` }} />
                  </div>
                </div>
              )}
              {batch.failureReason && (
                <div className="bg-destructive/10 text-destructive flex items-start gap-2 rounded-md px-3 py-2 text-sm">
                  <TriangleAlert className="mt-0.5 size-4 shrink-0" />
                  <span>{batch.failureReason}</span>
                </div>
              )}
              {!processing && attention > 0 && (
                <p className="bg-warning/15 rounded-md px-3 py-2 text-sm">
                  {formatNumber(attention)} row{attention === 1 ? ' was' : 's were'} not imported. Download &ldquo;Rows needing attention&rdquo; — it contains your original columns
                  plus the reason — fix them and upload the file again in Skip mode. Conflicts are never merged automatically; review the customers involved first.
                </p>
              )}
            </CardContent>
          </Card>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            {cards.map((c) => (
              <button
                key={c.key}
                type="button"
                onClick={() => choose(c.key)}
                aria-pressed={filter === c.key}
                className={cn('bg-card rounded-lg border p-3 text-left transition-colors', filter === c.key ? 'border-primary bg-primary/5' : 'hover:bg-muted/50')}
              >
                <p className="text-muted-foreground text-xs">{c.label}</p>
                <p className={cn('text-xl font-semibold', c.className)}>{formatNumber(c.value)}</p>
              </button>
            ))}
          </div>
        </>
      )}

      <DataTable
        id="import-rows"
        columns={columns}
        data={rowsQuery.data?.data}
        meta={rowsQuery.data?.meta}
        state={table}
        isLoading={rowsQuery.isLoading || batchQuery.isLoading}
        isFetching={rowsQuery.isFetching}
        enableSelection={false}
        rowNumbers={false}
        defaultPinned={['rowNumber']}
        emptyMessage={processing ? 'Rows appear here as they are processed…' : filter === 'ALL' ? 'No rows were processed' : 'No rows with this result'}
        toolbar={
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted-foreground">Showing</span>
            <span className="font-medium">
              {filter === 'ALL' ? 'all rows' : filter === 'ATTENTION' ? 'rows needing attention' : `${IMPORT_ROW_STATUS[filter].label.toLowerCase()} rows`}
            </span>
            {filter !== 'ATTENTION' && attention > 0 && (
              <Button variant="outline" size="xs" onClick={() => choose('ATTENTION')}>
                <TriangleAlert /> Only rows needing attention
              </Button>
            )}
            {filter !== 'ALL' && (
              <Button variant="ghost" size="xs" onClick={() => choose('ALL')}>
                Show all
              </Button>
            )}
          </div>
        }
      />

      {batch && <ImportWizard module={batch.module} open={wizardOpen} onOpenChange={setWizardOpen} />}
    </>
  );
}
