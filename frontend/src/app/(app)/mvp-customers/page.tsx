'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { customerService } from '@/services/modules';
import type { QueryParams } from '@/services/api-client';
import { useTableState } from '@/hooks/use-table-state';
import { useFilterOptions } from '@/hooks/use-filter-options';
import { formatDate, formatMoney, formatNumber } from '@/lib/format';
import { Badge } from '@/components/ui/badge';
import { Hint } from '@/components/ui/tooltip';
import { DataTable } from '@/components/data-table/data-table';
import { PageHeader } from '@/components/shared/page-header';
import { MultiSelectFilter, ResetFiltersButton, SearchInput } from '@/components/shared/filters';
import { RiskCheckValue } from '@/components/risk/risk-check';
import { useWhatsAppEnabled, WhatsAppSend } from '@/components/whatsapp/whatsapp-send';
import type { MvpCustomer } from '@/types/api';

interface Filters {
  district: string[];
  riskCheck: string[];
}

const NO_FILTERS: Filters = { district: [], riskCheck: [] };
const dash = <span className="text-muted-foreground">—</span>;

const baseColumns: ColumnDef<MvpCustomer, unknown>[] = [
  {
    id: 'customerId',
    accessorKey: 'customerId',
    header: 'Customer ID',
    size: 120,
    meta: { label: 'Customer ID' },
    cell: ({ row }) => (
      <Link href={`/customers/${row.original.id}`} className="text-primary font-mono text-xs font-medium hover:underline">
        {row.original.customerId}
      </Link>
    ),
  },
  { id: 'name', accessorKey: 'name', header: 'Name', size: 180, meta: { label: 'Name' } },
  {
    id: 'phone',
    accessorKey: 'phone',
    header: 'Phone Number',
    size: 130,
    meta: { label: 'Phone Number' },
    cell: ({ row }) => <span className="font-mono text-xs">{row.original.phone}</span>,
  },
  {
    id: 'address',
    accessorKey: 'address',
    header: 'Address',
    size: 260,
    meta: { label: 'Address' },
    cell: ({ row }) => <span title={row.original.address}>{row.original.address || dash}</span>,
  },
  {
    id: 'totalOrders',
    accessorKey: 'totalOrders',
    header: 'Total Orders',
    size: 110,
    meta: { label: 'Total Orders', align: 'right' },
    cell: ({ row }) => (
      <span className="inline-flex items-center gap-1.5">
        <span className="tabular font-medium">{formatNumber(row.original.totalOrders)}</span>
        {row.original.cancelledOrders > 0 && (
          <Badge variant="destructive" className="px-1 text-[10px]" title={`${row.original.cancelledOrders} cancelled`}>
            {row.original.cancelledOrders} cxl
          </Badge>
        )}
      </span>
    ),
  },
  {
    id: 'totalPaid',
    accessorKey: 'totalPaid',
    header: () => (
      <Hint label="Price + DC − Discount over all orders, excluding orders marked Cancelled">
        <span>Total Pay</span>
      </Hint>
    ),
    size: 130,
    meta: { label: 'Total Pay', align: 'right' },
    cell: ({ row }) => <span className="tabular font-semibold">{formatMoney(row.original.totalPaid)}</span>,
  },
  {
    id: 'riskCheck',
    accessorKey: 'riskCheck',
    header: 'Risk Check',
    size: 170,
    meta: { label: 'Risk Check' },
    cell: ({ row }) => <RiskCheckValue customer={row.original} />,
  },
  // Extra context, hidden by default.
  {
    id: 'cancelledOrders',
    accessorKey: 'cancelledOrders',
    header: 'Cancelled',
    size: 100,
    meta: { label: 'Cancelled orders', align: 'right' },
    cell: ({ row }) => <span className="tabular">{formatNumber(row.original.cancelledOrders)}</span>,
  },
  {
    id: 'lastOrderDate',
    accessorKey: 'lastOrderDate',
    header: 'Last order',
    size: 112,
    meta: { label: 'Last order' },
    cell: ({ row }) => (row.original.lastOrderDate ? <span className="tabular">{formatDate(row.original.lastOrderDate)}</span> : dash),
  },
  { id: 'district', accessorKey: 'district', header: 'District', size: 110, meta: { label: 'District' } },
];

/** Opens the Send dialog with the customer's templates already filled in. */
const whatsappColumn: ColumnDef<MvpCustomer, unknown> = {
  id: 'whatsapp',
  header: 'Send Message',
  size: 110,
  enableSorting: false,
  enableResizing: false,
  meta: { label: 'Send Message', align: 'center' },
  cell: ({ row }) => <WhatsAppSend customer={row.original} />,
};

export default function MvpCustomersPage() {
  const router = useRouter();
  const options = useFilterOptions();
  const whatsappEnabled = useWhatsAppEnabled();
  // The column is left out entirely when WhatsApp is off, rather than shown empty.
  const columns = React.useMemo(() => (whatsappEnabled ? [...baseColumns, whatsappColumn] : baseColumns), [whatsappEnabled]);
  const table = useTableState({ id: 'mvp-customers', defaultSort: { id: 'totalPaid', desc: true } });
  const [filters, setFiltersRaw] = React.useState<Filters>(NO_FILTERS);

  const setFilters = (patch: Partial<Filters>) => {
    setFiltersRaw((f) => ({ ...f, ...patch }));
    table.setPage(1);
  };

  const filterParams: QueryParams = {
    search: table.query.search,
    sortBy: table.query.sortBy,
    sortDir: table.query.sortDir,
    district: filters.district,
    riskCheck: filters.riskCheck,
  };

  const listQuery = useQuery({
    queryKey: ['mvp-customers', table.query.page, table.query.pageSize, filterParams],
    queryFn: () => customerService.mvp({ ...filterParams, page: table.query.page, pageSize: table.query.pageSize }),
    placeholderData: keepPreviousData,
  });

  const anyFilter = Boolean(table.search) || JSON.stringify(filters) !== JSON.stringify(NO_FILTERS);

  return (
    <>
      <PageHeader
        title="MVP Customers"
        description="All customers ranked by what they have paid. Click a Risk Check value for the full Delivery Lens result, or ▶ to run a new check."
      />

      <DataTable
        id="mvp-customers"
        columns={columns}
        data={listQuery.data?.data}
        meta={listQuery.data?.meta}
        state={table}
        isLoading={listQuery.isLoading}
        isFetching={listQuery.isFetching}
        enableSelection={false}
        defaultPinned={['customerId']}
        defaultHidden={['cancelledOrders', 'lastOrderDate', 'district']}
        onRowDoubleClick={(row) => router.push(`/customers/${row.id}`)}
        emptyMessage={anyFilter ? 'No customers match the current search or filters' : 'No customers yet.'}
        toolbar={
          <>
            <SearchInput value={table.search} onChange={table.setSearch} placeholder="Search Customer ID, phone, name, invoice…" />
            <MultiSelectFilter label="District" options={options.districts} value={filters.district} onChange={(district) => setFilters({ district })} />
            {options.riskChecks.length > 0 && (
              <MultiSelectFilter label="Risk Check" options={options.riskChecks} value={filters.riskCheck} onChange={(riskCheck) => setFilters({ riskCheck })} />
            )}
            <ResetFiltersButton
              visible={anyFilter}
              onClick={() => {
                setFiltersRaw(NO_FILTERS);
                table.setSearch('');
              }}
            />
          </>
        }
      />
    </>
  );
}
