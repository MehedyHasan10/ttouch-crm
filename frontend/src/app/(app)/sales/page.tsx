'use client';

import * as React from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-toastify';
import { Plus, Trash2, Upload } from 'lucide-react';
import { saleService } from '@/services/modules';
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
import {
  DateRangeFilter,
  MoreFilters,
  MultiSelectFilter,
  RangeFields,
  ResetFiltersButton,
  SearchInput,
  type DateRange,
} from '@/components/shared/filters';
import { saleColumns } from '@/components/sales/sale-columns';
import { SaleForm } from '@/components/sales/sale-form';
import { SaleSheet } from '@/components/sales/sale-sheet';
import { SalesSummaryCards } from '@/components/sales/sales-summary';
import type { Paginated, Sale } from '@/types/api';

interface Filters {
  dates: DateRange;
  agent: string[];
  district: string[];
  division: string[];
  isdOsd: string[];
  minQuantity?: string;
  maxQuantity?: string;
  minPrice?: string;
  maxPrice?: string;
  minCod?: string;
  maxCod?: string;
}

const NO_FILTERS: Filters = { dates: {}, agent: [], district: [], division: [], isdOsd: [] };

/** Optional amounts: clearing the cell means zero (the API ignores blank amounts on update). */
const OPTIONAL_AMOUNTS = ['dc', 'advance', 'discount'];

export default function SalesPage() {
  const { can } = useAuth();
  const queryClient = useQueryClient();
  const options = useFilterOptions();
  const table = useTableState({ id: 'sales', defaultSort: { id: 'date', desc: true } });
  const [filters, setFiltersRaw] = React.useState<Filters>(NO_FILTERS);
  const [formOpen, setFormOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<Sale | null>(null);
  const [viewing, setViewing] = React.useState<Sale | null>(null);
  const [deleting, setDeleting] = React.useState<Sale[] | null>(null);
  const [importOpen, setImportOpen] = React.useState(false);
  const { setSearch } = table;

  // Deep links such as /sales?search=INV-1001 (used from the issue view).
  React.useEffect(() => {
    const search = new URLSearchParams(window.location.search).get('search');
    if (search) setSearch(search);
  }, [setSearch]);

  const setFilters = (patch: Partial<Filters>) => {
    setFiltersRaw((f) => ({ ...f, ...patch }));
    table.setPage(1);
  };

  const scopeParams: QueryParams = {
    search: table.query.search,
    dateFrom: filters.dates.from,
    dateTo: filters.dates.to,
    agent: filters.agent,
    district: filters.district,
    division: filters.division,
    isdOsd: filters.isdOsd,
    minQuantity: filters.minQuantity,
    maxQuantity: filters.maxQuantity,
    minPrice: filters.minPrice,
    maxPrice: filters.maxPrice,
    minCod: filters.minCod,
    maxCod: filters.maxCod,
  };
  const filterParams: QueryParams = { ...scopeParams, sortBy: table.query.sortBy, sortDir: table.query.sortDir };

  const listQuery = useQuery({
    queryKey: ['sales', table.query.page, table.query.pageSize, filterParams],
    queryFn: () => saleService.list({ ...filterParams, page: table.query.page, pageSize: table.query.pageSize }),
    placeholderData: keepPreviousData,
  });

  const summaryQuery = useQuery({
    queryKey: ['sales-summary', scopeParams],
    queryFn: () => saleService.summary(scopeParams).then((r) => r.data),
    placeholderData: keepPreviousData,
  });

  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['sales'] }),
      queryClient.invalidateQueries({ queryKey: ['sales-summary'] }),
      queryClient.invalidateQueries({ queryKey: ['sale-detail'] }),
    ]);

  /** Other modules show the same invoices; mark their cached lists stale. */
  const invalidateRelated = () => {
    void queryClient.invalidateQueries({ queryKey: ['main-records'] });
    void queryClient.invalidateQueries({ queryKey: ['issues'] });
    void queryClient.invalidateQueries({ queryKey: ['customers'] });
  };

  const onCellEdit = async (row: Sale, columnId: string, value: string) => {
    try {
      const payload = OPTIONAL_AMOUNTS.includes(columnId) && !value.trim() ? '0' : value;
      const res = await saleService.update(row.id, { [columnId]: payload });
      queryClient.setQueriesData<Paginated<Sale>>({ queryKey: ['sales'] }, (old) =>
        old && Array.isArray(old.data) ? { ...old, data: old.data.map((r) => (r.id === row.id ? res.data : r)) } : old,
      );
      (res.warnings ?? []).forEach((w) => toast.warning(w));
      toast.success('Saved', { autoClose: 1500 });
      void queryClient.invalidateQueries({ queryKey: ['sales-summary'] });
      void queryClient.invalidateQueries({ queryKey: ['sale-detail', row.id] });
      invalidateRelated();
      if (columnId.startsWith('delivery')) void queryClient.invalidateQueries({ queryKey: ['filter-options'] });
    } catch (e) {
      throw new Error(errorMessage(e));
    }
  };

  const openEdit = (s: Sale) => {
    setViewing(null);
    setEditing(s);
    setFormOpen(true);
  };

  const columns = React.useMemo(
    () =>
      saleColumns({
        onView: setViewing,
        onEdit: openEdit,
        onDelete: (s) => setDeleting([s]),
        canEdit: can('sales.update'),
        canDelete: can('sales.delete'),
      }),
    [can],
  );

  const moreActive = [filters.minQuantity, filters.maxQuantity, filters.minPrice, filters.maxPrice, filters.minCod, filters.maxCod].filter(Boolean).length;
  const anyFilter = Boolean(table.search) || JSON.stringify(filters) !== JSON.stringify(NO_FILTERS);

  const confirmDelete = async () => {
    if (!deleting) return;
    try {
      const ids = deleting.map((s) => s.id);
      const res = ids.length === 1 ? await saleService.remove(ids[0]) : await saleService.bulkDelete(ids);
      toast.success(res.message);
      table.clearSelection();
      void refresh();
      invalidateRelated();
    } catch (e) {
      toast.error(errorMessage(e));
      throw e;
    }
  };

  const selectedRows = (ids: string[]) => {
    const byId = new Map((listQuery.data?.data ?? []).map((s) => [s.id, s]));
    return ids.map((id) => byId.get(id) ?? ({ id, invoice: '', issueCount: 0 } as Sale));
  };

  // Rows selected on other pages are not loaded, so their issue counts are unknown.
  const deletingIssues = deleting?.every((s) => s.invoice) ? deleting.reduce((n, s) => n + s.issueCount, 0) : 0;

  return (
    <>
      <PageHeader
        title="Sales"
        description="Every invoice with its amounts and delivery details. Double-click a cell to edit it; COD is recalculated automatically."
        actions={
          <>
            {can('sales.import') && (
              <Button variant="outline" onClick={() => setImportOpen(true)}>
                <Upload /> Bulk upload
              </Button>
            )}
            {can('sales.create') && (
              <Button
                onClick={() => {
                  setEditing(null);
                  setFormOpen(true);
                }}
              >
                <Plus /> New sale
              </Button>
            )}
          </>
        }
      />

      <SalesSummaryCards summary={summaryQuery.data} loading={summaryQuery.isLoading} />

      <DataTable
        id="sales"
        columns={columns}
        data={listQuery.data?.data}
        meta={listQuery.data?.meta}
        state={table}
        isLoading={listQuery.isLoading}
        isFetching={listQuery.isFetching}
        defaultPinned={['salesId', 'invoice']}
        defaultHidden={['deliveryAddress', 'deliveryDivision', 'deliveryIsdOsd']}
        onCellEdit={can('sales.update') ? onCellEdit : undefined}
        onRowDoubleClick={setViewing}
        emptyMessage={anyFilter ? 'No sales match the current search or filters' : 'No sales yet. Add a sale or use Bulk upload.'}
        toolbar={
          <>
            <SearchInput value={table.search} onChange={table.setSearch} placeholder="Search invoice, customer, phone, note…" />
            <DateRangeFilter value={filters.dates} onChange={(dates) => setFilters({ dates })} />
            {options.agents.length > 0 && (
              <MultiSelectFilter label="Agent" options={options.agents} value={filters.agent} onChange={(agent) => setFilters({ agent })} />
            )}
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
            <MoreFilters
              activeCount={moreActive}
              onClear={() => setFilters({ minQuantity: undefined, maxQuantity: undefined, minPrice: undefined, maxPrice: undefined, minCod: undefined, maxCod: undefined })}
            >
              <RangeFields label="Quantity" min={filters.minQuantity} max={filters.maxQuantity} onChange={(minQuantity, maxQuantity) => setFilters({ minQuantity, maxQuantity })} />
              <RangeFields label="Price" min={filters.minPrice} max={filters.maxPrice} onChange={(minPrice, maxPrice) => setFilters({ minPrice, maxPrice })} />
              <RangeFields label="COD" min={filters.minCod} max={filters.maxCod} onChange={(minCod, maxCod) => setFilters({ minCod, maxCod })} />
            </MoreFilters>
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
          can('sales.export') && (
            <ExportMenu onExport={saleService.export} filters={filterParams} selectedIds={table.selectedIds} filteredCount={listQuery.data?.meta.total} />
          )
        }
        selectionActions={(ids) =>
          can('sales.delete') && (
            <Button variant="destructive" size="sm" onClick={() => setDeleting(selectedRows(ids))}>
              <Trash2 /> Delete {pluralize(ids.length, 'sale')}
            </Button>
          )
        }
      />

      <SaleForm
        open={formOpen}
        onOpenChange={setFormOpen}
        sale={editing}
        onSaved={() => {
          void refresh();
          invalidateRelated();
          void queryClient.invalidateQueries({ queryKey: ['filter-options'] });
        }}
      />
      <SaleSheet sale={viewing} onOpenChange={(o) => !o && setViewing(null)} canEdit={can('sales.update')} onEdit={openEdit} />
      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(o) => !o && setDeleting(null)}
        destructive
        title={deleting && deleting.length > 1 ? `Delete ${deleting.length} sales?` : 'Delete this sale?'}
        description={
          deleting && deleting.length === 1 && deleting[0].invoice
            ? `Invoice ${deleting[0].invoice}${deleting[0].issueCount ? ` and its ${pluralize(deleting[0].issueCount, 'linked issue')}` : ' and any linked issues'} will be permanently deleted. The customer profile is kept.`
            : `The selected invoices${deletingIssues ? ` and ${pluralize(deletingIssues, 'linked issue')}` : ' and their linked issues'} will be permanently deleted. Customer profiles are kept.`
        }
        confirmLabel="Delete"
        onConfirm={confirmDelete}
      />
      <ImportWizard
        module="sales"
        open={importOpen}
        onOpenChange={setImportOpen}
        onCompleted={() => {
          void refresh();
          invalidateRelated();
        }}
      />
    </>
  );
}
