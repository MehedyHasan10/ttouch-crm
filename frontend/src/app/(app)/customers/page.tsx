'use client';

import * as React from 'react';
import Link from 'next/link';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-toastify';
import { GitMerge, Plus, Trash2, Upload } from 'lucide-react';
import { customerService } from '@/services/modules';
import { errorMessage, type QueryParams } from '@/services/api-client';
import { useAuth } from '@/providers/auth-provider';
import { useTableState } from '@/hooks/use-table-state';
import { useFilterOptions } from '@/hooks/use-filter-options';
import { pluralize } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/data-table/data-table';
import { PageHeader } from '@/components/shared/page-header';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { ExportMenu } from '@/components/shared/export-menu';
import { ImportWizard } from '@/components/shared/import-wizard';
import { DateRangeFilter, MultiSelectFilter, ResetFiltersButton, SearchInput, SelectFilter, type DateRange } from '@/components/shared/filters';
import { customerColumns } from '@/components/customers/customer-columns';
import { useWhatsAppEnabled } from '@/components/whatsapp/whatsapp-send';
import { CustomerForm } from '@/components/customers/customer-form';
import { customerKeys } from '@/components/customers/customer-utils';
import type { CustomerListItem } from '@/types/api';

interface Filters {
  dates: DateRange;
  district: string[];
  division: string[];
  riskCheck: string[];
  isdOsd: string[];
  activity?: string;
}

const NO_FILTERS: Filters = { dates: {}, district: [], division: [], riskCheck: [], isdOsd: [] };

const ACTIVITY_OPTIONS = [
  { label: 'New (30 days)', value: 'new' },
  { label: 'Active (ordered in 90 days)', value: 'active' },
  { label: 'Inactive (no order in 90 days)', value: 'inactive' },
  { label: 'No orders', value: 'no_orders' },
  { label: 'Has open issues', value: 'open_issues' },
];

/** Fields whose change can affect filter option lists. */
const OPTION_FIELDS = ['district', 'division', 'riskCheck'];

export default function CustomersPage() {
  const { can } = useAuth();
  const whatsappEnabled = useWhatsAppEnabled();
  const queryClient = useQueryClient();
  const options = useFilterOptions();
  const table = useTableState({ id: 'customers', defaultSort: { id: 'createdAt', desc: true } });
  const [filters, setFiltersRaw] = React.useState<Filters>(NO_FILTERS);
  const [formOpen, setFormOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<CustomerListItem | null>(null);
  const [deleting, setDeleting] = React.useState<CustomerListItem[] | null>(null);
  const [importOpen, setImportOpen] = React.useState(false);

  const setFilters = (patch: Partial<Filters>) => {
    setFiltersRaw((f) => ({ ...f, ...patch }));
    table.setPage(1);
  };

  const filterParams: QueryParams = {
    search: table.query.search,
    sortBy: table.query.sortBy,
    sortDir: table.query.sortDir,
    dateFrom: filters.dates.from,
    dateTo: filters.dates.to,
    district: filters.district,
    division: filters.division,
    riskCheck: filters.riskCheck,
    isdOsd: filters.isdOsd,
    activity: filters.activity,
  };

  const listQuery = useQuery({
    queryKey: [...customerKeys.list, table.query.page, table.query.pageSize, filterParams],
    queryFn: () => customerService.list({ ...filterParams, page: table.query.page, pageSize: table.query.pageSize }),
    placeholderData: keepPreviousData,
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: customerKeys.list });

  const onCellEdit = async (row: CustomerListItem, columnId: string, value: string) => {
    try {
      const res = await customerService.update(row.id, { [columnId]: value });
      // The update returns the profile without totals; keep the row's order/issue totals.
      queryClient.setQueriesData<{ data: CustomerListItem[] }>({ queryKey: customerKeys.list }, (old) =>
        old ? { ...old, data: old.data.map((r) => (r.id === row.id ? { ...r, ...res.data } : r)) } : old,
      );
      void queryClient.invalidateQueries({ queryKey: customerKeys.profile(row.id) });
      (res.warnings ?? []).forEach((w) => toast.warning(w));
      toast.success('Saved', { autoClose: 1500 });
      if (OPTION_FIELDS.includes(columnId)) void queryClient.invalidateQueries({ queryKey: ['filter-options'] });
    } catch (e) {
      throw new Error(errorMessage(e));
    }
  };

  const columns = React.useMemo(
    () =>
      customerColumns({
        onEdit: (r) => {
          setEditing(r);
          setFormOpen(true);
        },
        onDelete: (r) => setDeleting([r]),
        canEdit: can('customers.update'),
        canDelete: can('customers.delete'),
        showWhatsApp: whatsappEnabled,
      }),
    [can, whatsappEnabled],
  );

  const anyFilter = Boolean(table.search) || JSON.stringify(filters) !== JSON.stringify(NO_FILTERS);

  const confirmDelete = async () => {
    if (!deleting) return;
    try {
      const ids = deleting.map((r) => r.id);
      const res = ids.length === 1 ? await customerService.remove(ids[0]) : await customerService.bulkDelete(ids);
      toast.success(res.message);
      table.clearSelection();
      for (const id of ids) queryClient.removeQueries({ queryKey: customerKeys.profile(id) });
      void refresh();
    } catch (e) {
      // The server refuses customers that still have orders or issues and explains which one.
      toast.error(errorMessage(e));
      throw e;
    }
  };

  const selectedRows = (ids: string[]) => {
    const byId = new Map((listQuery.data?.data ?? []).map((r) => [r.id, r]));
    return ids.map((id) => byId.get(id) ?? ({ id } as CustomerListItem));
  };

  const deletingWithHistory = (deleting ?? []).filter((c) => c.totalOrders > 0 || c.totalIssues > 0);

  return (
    <>
      <PageHeader
        title="Customer Management"
        description="One profile per customer, identified by phone number, with their order and issue totals. Double-click a cell to edit it."
        actions={
          <>
            {can('customers.merge') && (
              <Button variant="outline" asChild>
                <Link href="/customers/duplicates">
                  <GitMerge /> Find duplicates
                </Link>
              </Button>
            )}
            {can('customers.import') && (
              <Button variant="outline" onClick={() => setImportOpen(true)}>
                <Upload /> Bulk upload
              </Button>
            )}
            {can('customers.create') && (
              <Button
                onClick={() => {
                  setEditing(null);
                  setFormOpen(true);
                }}
              >
                <Plus /> Add customer
              </Button>
            )}
          </>
        }
      />

      <DataTable
        id="customers"
        columns={columns}
        data={listQuery.data?.data}
        meta={listQuery.data?.meta}
        state={table}
        isLoading={listQuery.isLoading}
        isFetching={listQuery.isFetching}
        defaultPinned={['customerId', 'name']}
        defaultHidden={['updatedAt']}
        onCellEdit={can('customers.update') ? onCellEdit : undefined}
        emptyMessage={anyFilter ? 'No customers match the current search or filters' : 'No customers yet. Add a customer or use Bulk upload.'}
        toolbar={
          <>
            <SearchInput value={table.search} onChange={table.setSearch} placeholder="Search Customer ID, phone, name, invoice…" />
            <DateRangeFilter label="Created" value={filters.dates} onChange={(dates) => setFilters({ dates })} />
            <MultiSelectFilter label="District" options={options.districts} value={filters.district} onChange={(district) => setFilters({ district })} />
            <MultiSelectFilter label="Division" options={options.divisions} value={filters.division} onChange={(division) => setFilters({ division })} />
            <MultiSelectFilter
              label="ISD/OSD"
              options={[
                { label: 'ISD', value: 'ISD' },
                { label: 'OSD', value: 'OSD' },
              ]}
              value={filters.isdOsd}
              onChange={(isdOsd) => setFilters({ isdOsd })}
            />
            {options.riskChecks.length > 0 && (
              <MultiSelectFilter label="Risk Check" options={options.riskChecks} value={filters.riskCheck} onChange={(riskCheck) => setFilters({ riskCheck })} />
            )}
            <SelectFilter label="Activity" options={ACTIVITY_OPTIONS} value={filters.activity} onChange={(activity) => setFilters({ activity })} />
            <ResetFiltersButton
              visible={anyFilter}
              onClick={() => {
                setFiltersRaw(NO_FILTERS);
                table.setSearch('');
              }}
            />
          </>
        }
        actions={
          can('customers.export') && (
            <ExportMenu onExport={customerService.export} filters={filterParams} selectedIds={table.selectedIds} filteredCount={listQuery.data?.meta.total} />
          )
        }
        selectionActions={(ids) =>
          can('customers.delete') && (
            <Button variant="destructive" size="sm" onClick={() => setDeleting(selectedRows(ids))}>
              <Trash2 /> Delete {pluralize(ids.length, 'customer')}
            </Button>
          )
        }
      />

      <CustomerForm
        open={formOpen}
        onOpenChange={setFormOpen}
        customer={editing}
        onSaved={(c) => {
          void refresh();
          void queryClient.invalidateQueries({ queryKey: customerKeys.profile(c.id) });
          void queryClient.invalidateQueries({ queryKey: ['filter-options'] });
        }}
      />
      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(o) => !o && setDeleting(null)}
        destructive
        title={deleting && deleting.length > 1 ? `Delete ${deleting.length} customers?` : `Delete ${deleting?.[0]?.customerId ?? 'this customer'}?`}
        description={
          deletingWithHistory.length
            ? `${pluralize(deletingWithHistory.length, 'selected customer')} still ${deletingWithHistory.length === 1 ? 'has' : 'have'} orders or issues and cannot be deleted. Delete those records first, or merge the duplicate profile instead.`
            : 'The customer profile, its phone numbers and address history will be permanently deleted. Customers with orders or issues cannot be deleted.'
        }
        confirmLabel="Delete"
        onConfirm={confirmDelete}
      />
      <ImportWizard module="customers" open={importOpen} onOpenChange={setImportOpen} onCompleted={refresh} />
    </>
  );
}
