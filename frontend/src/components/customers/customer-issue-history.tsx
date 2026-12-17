'use client';

import * as React from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { customerService } from '@/services/modules';
import type { QueryParams } from '@/services/api-client';
import { useTableState } from '@/hooks/use-table-state';
import { formatDate } from '@/lib/format';
import { ISSUE_PRIORITY, ISSUE_STATUS } from '@/lib/constants';
import { DataTable } from '@/components/data-table/data-table';
import { IssueStatusBadge, PriorityBadge } from '@/components/shared/badges';
import { DateRangeFilter, MultiSelectFilter, ResetFiltersButton, SearchInput, type DateRange } from '@/components/shared/filters';
import { customerKeys } from './customer-utils';
import type { Issue, IssuePriority, IssueStatus } from '@/types/api';

const dash = <span className="text-muted-foreground">—</span>;

const STATUS_OPTIONS = (Object.keys(ISSUE_STATUS) as IssueStatus[]).map((s) => ({ label: ISSUE_STATUS[s].label, value: s }));
const PRIORITY_OPTIONS = (Object.keys(ISSUE_PRIORITY) as IssuePriority[]).map((p) => ({ label: ISSUE_PRIORITY[p].label, value: p }));

const columns: ColumnDef<Issue, unknown>[] = [
  { id: 'issueId', accessorKey: 'issueId', header: 'Issue ID', size: 110, meta: { label: 'Issue ID' }, cell: ({ row }) => <span className="font-mono text-xs">{row.original.issueId}</span> },
  { id: 'date', accessorKey: 'date', header: 'Date', size: 112, meta: { label: 'Date' }, cell: ({ row }) => <span className="tabular">{formatDate(row.original.date)}</span> },
  { id: 'invoice', accessorKey: 'invoice', header: 'Invoice', size: 120, meta: { label: 'Invoice' }, cell: ({ row }) => (row.original.invoice ? <span className="font-medium">{row.original.invoice}</span> : dash) },
  { id: 'cr', accessorKey: 'cr', header: 'CR', size: 100, meta: { label: 'CR' }, cell: ({ row }) => row.original.cr || dash },
  {
    id: 'issue',
    accessorKey: 'issue',
    header: 'Issue',
    size: 240,
    enableSorting: false,
    meta: { label: 'Issue' },
    cell: ({ row }) => <span title={row.original.issue}>{row.original.issue || dash}</span>,
  },
  { id: 'status', accessorKey: 'status', header: 'Status', size: 110, meta: { label: 'Status' }, cell: ({ row }) => <IssueStatusBadge status={row.original.status} /> },
  { id: 'priority', accessorKey: 'priority', header: 'Priority', size: 100, meta: { label: 'Priority' }, cell: ({ row }) => <PriorityBadge priority={row.original.priority} /> },
  {
    id: 'resolution',
    accessorKey: 'resolution',
    header: 'Resolution',
    size: 220,
    enableSorting: false,
    meta: { label: 'Resolution' },
    cell: ({ row }) => <span title={row.original.resolution}>{row.original.resolution || dash}</span>,
  },
  {
    id: 'assignedTo',
    accessorKey: 'assignedTo',
    header: 'Assigned to',
    size: 140,
    enableSorting: false,
    meta: { label: 'Assigned to' },
    cell: ({ row }) => row.original.assignedTo?.name ?? <span className="text-muted-foreground">Unassigned</span>,
  },
  {
    id: 'note',
    accessorKey: 'note',
    header: 'Note',
    size: 180,
    enableSorting: false,
    meta: { label: 'Note' },
    cell: ({ row }) => <span title={row.original.note}>{row.original.note || dash}</span>,
  },
];

/** Every issue logged for one customer (Issue History tab). */
export function CustomerIssueHistory({ customerRef }: { customerRef: string }) {
  const table = useTableState({ id: 'customer-issues', defaultSort: { id: 'date', desc: true } });
  const [dates, setDatesRaw] = React.useState<DateRange>({});
  const [status, setStatusRaw] = React.useState<string[]>([]);
  const [priority, setPriorityRaw] = React.useState<string[]>([]);
  const withPageReset =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v);
      table.setPage(1);
    };
  const setDates = withPageReset(setDatesRaw);
  const setStatus = withPageReset(setStatusRaw);
  const setPriority = withPageReset(setPriorityRaw);

  const params: QueryParams = {
    search: table.query.search,
    sortBy: table.query.sortBy,
    sortDir: table.query.sortDir,
    dateFrom: dates.from,
    dateTo: dates.to,
    status,
    priority,
    page: table.query.page,
    pageSize: table.query.pageSize,
  };

  const query = useQuery({
    queryKey: [...customerKeys.issues(customerRef), params],
    queryFn: () => customerService.issues(customerRef, params),
    placeholderData: keepPreviousData,
  });

  const anyFilter = Boolean(table.search || dates.from || dates.to || status.length || priority.length);

  return (
    <DataTable
      id="customer-issues"
      columns={columns}
      data={query.data?.data}
      meta={query.data?.meta}
      state={table}
      isLoading={query.isLoading}
      isFetching={query.isFetching}
      enableSelection={false}
      defaultPinned={['issueId']}
      defaultHidden={['note']}
      emptyMessage={anyFilter ? 'No issues match the current search or filters' : 'No issues have been logged for this customer'}
      toolbar={
        <>
          <SearchInput value={table.search} onChange={table.setSearch} placeholder="Search issue, CR, invoice, resolution…" />
          <DateRangeFilter value={dates} onChange={setDates} label="Issue date" />
          <MultiSelectFilter label="Status" options={STATUS_OPTIONS} value={status} onChange={setStatus} />
          <MultiSelectFilter label="Priority" options={PRIORITY_OPTIONS} value={priority} onChange={setPriority} />
          <ResetFiltersButton
            visible={anyFilter}
            onClick={() => {
              setDatesRaw({});
              setStatusRaw([]);
              setPriorityRaw([]);
              table.setSearch('');
            }}
          />
        </>
      }
    />
  );
}
