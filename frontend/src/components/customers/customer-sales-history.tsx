'use client';

import * as React from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { customerService } from '@/services/modules';
import type { QueryParams } from '@/services/api-client';
import { useTableState } from '@/hooks/use-table-state';
import { formatDate, formatMoney } from '@/lib/format';
import { Badge } from '@/components/ui/badge';
import { Hint } from '@/components/ui/tooltip';
import { DataTable } from '@/components/data-table/data-table';
import { AgentBadge, IsdOsdBadge } from '@/components/shared/badges';
import { DateRangeFilter, ResetFiltersButton, SearchInput, type DateRange } from '@/components/shared/filters';
import { customerKeys } from './customer-utils';
import type { Sale } from '@/types/api';

const dash = <span className="text-muted-foreground">—</span>;
const money = (id: keyof Sale, label: string, header: React.ReactNode = label): ColumnDef<Sale, unknown> => ({
  id,
  accessorKey: id,
  header: () => header,
  size: 104,
  meta: { label, align: 'right' },
  cell: ({ row }) => formatMoney(row.original[id] as string),
});

const columns: ColumnDef<Sale, unknown>[] = [
  { id: 'salesId', accessorKey: 'salesId', header: 'Sales ID', size: 110, meta: { label: 'Sales ID' }, cell: ({ row }) => <span className="font-mono text-xs">{row.original.salesId}</span> },
  { id: 'date', accessorKey: 'date', header: 'Date', size: 112, meta: { label: 'Date' }, cell: ({ row }) => <span className="tabular">{formatDate(row.original.date)}</span> },
  { id: 'invoice', accessorKey: 'invoice', header: 'Invoice', size: 120, meta: { label: 'Invoice' }, cell: ({ row }) => <span className="font-medium">{row.original.invoice}</span> },
  { id: 'quantity', accessorKey: 'quantity', header: 'Qty', size: 70, meta: { label: 'Quantity', align: 'right' } },
  money('price', 'Price'),
  money('dc', 'DC (Delivery Charge)', 'DC'),
  money('advance', 'Advance'),
  money('discount', 'Discount'),
  {
    ...money(
      'cod',
      'COD',
      <Hint label="Price + DC − Advance − Discount">
        <span>COD</span>
      </Hint>,
    ),
    cell: ({ row }) => <span className="font-semibold">{formatMoney(row.original.cod)}</span>,
  },
  {
    id: 'deliveryAddress',
    accessorKey: 'deliveryAddress',
    header: 'Delivery address',
    size: 220,
    enableSorting: false,
    meta: { label: 'Delivery address' },
    cell: ({ row }) => <span title={row.original.deliveryAddress}>{row.original.deliveryAddress || dash}</span>,
  },
  { id: 'deliveryDistrict', accessorKey: 'deliveryDistrict', header: 'District', size: 110, meta: { label: 'District' }, cell: ({ row }) => row.original.deliveryDistrict || dash },
  {
    id: 'deliveryIsdOsd',
    accessorKey: 'deliveryIsdOsd',
    header: 'ISD/OSD',
    size: 86,
    enableSorting: false,
    meta: { label: 'ISD/OSD', align: 'center' },
    cell: ({ row }) => <IsdOsdBadge value={row.original.deliveryIsdOsd} />,
  },
  {
    id: 'issueCount',
    accessorKey: 'issueCount',
    header: 'Issues',
    size: 76,
    enableSorting: false,
    meta: { label: 'Issues', align: 'right' },
    cell: ({ row }) => (row.original.issueCount > 0 ? <Badge variant="warning">{row.original.issueCount}</Badge> : <span className="text-muted-foreground">0</span>),
  },
  {
    id: 'agent',
    accessorKey: 'agent',
    header: 'Agent',
    size: 96,
    meta: { label: 'Agent' },
    cell: ({ row }) => <AgentBadge value={row.original.agent} />,
  },
  {
    id: 'note',
    accessorKey: 'note',
    header: 'Note',
    size: 180,
    meta: { label: 'Note' },
    cell: ({ row }) => <span title={row.original.note}>{row.original.note || dash}</span>,
  },
];

/** Every invoice of one customer (Sales History tab). */
export function CustomerSalesHistory({ customerRef }: { customerRef: string }) {
  const table = useTableState({ id: 'customer-sales', defaultSort: { id: 'date', desc: true } });
  const [dates, setDatesRaw] = React.useState<DateRange>({});
  const setDates = (d: DateRange) => {
    setDatesRaw(d);
    table.setPage(1);
  };

  const params: QueryParams = {
    search: table.query.search,
    sortBy: table.query.sortBy,
    sortDir: table.query.sortDir,
    dateFrom: dates.from,
    dateTo: dates.to,
    page: table.query.page,
    pageSize: table.query.pageSize,
  };

  const query = useQuery({
    queryKey: [...customerKeys.sales(customerRef), params],
    queryFn: () => customerService.sales(customerRef, params),
    placeholderData: keepPreviousData,
  });

  const anyFilter = Boolean(table.search || dates.from || dates.to);

  return (
    <DataTable
      id="customer-sales"
      columns={columns}
      data={query.data?.data}
      meta={query.data?.meta}
      state={table}
      isLoading={query.isLoading}
      isFetching={query.isFetching}
      enableSelection={false}
      defaultPinned={['salesId']}
      defaultHidden={['deliveryIsdOsd', 'note']}
      emptyMessage={anyFilter ? 'No orders match the current search or dates' : 'This customer has no orders yet'}
      toolbar={
        <>
          <SearchInput value={table.search} onChange={table.setSearch} placeholder="Search invoice, note, delivery address…" />
          <DateRangeFilter value={dates} onChange={setDates} label="Order date" />
          <ResetFiltersButton
            visible={anyFilter}
            onClick={() => {
              setDates({});
              table.setSearch('');
            }}
          />
        </>
      }
    />
  );
}
