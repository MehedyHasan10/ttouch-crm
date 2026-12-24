'use client';

import * as React from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-toastify';
import { Plus, Trash2, Upload } from 'lucide-react';
import { mainService } from '@/services/modules';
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
  SelectFilter,
  type DateRange,
} from '@/components/shared/filters';
import { mainColumns } from '@/components/main-data/main-columns';
import { MainRecordForm } from '@/components/main-data/main-record-form';
import { MainRecordSheet } from '@/components/main-data/main-record-sheet';
import type { MainRecord } from '@/types/api';

interface Filters {
  dates: DateRange;
  agent: string[];
  district: string[];
  division: string[];
  riskCheck: string[];
  isdOsd: string[];
  hasIssue?: string;
  issueStatus: string[];
  minPrice?: string;
  maxPrice?: string;
  minCod?: string;
  maxCod?: string;
  minQuantity?: string;
  maxQuantity?: string;
}

const NO_FILTERS: Filters = { dates: {}, agent: [], district: [], division: [], riskCheck: [], isdOsd: [], issueStatus: [] };

export default function MainDataPage() {
  const { can } = useAuth();
  const queryClient = useQueryClient();
  const options = useFilterOptions();
  const table = useTableState({ id: 'main-data', defaultSort: { id: 'date', desc: true } });
  const [filters, setFiltersRaw] = React.useState<Filters>(NO_FILTERS);
  const [formOpen, setFormOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<MainRecord | null>(null);
  const [viewing, setViewing] = React.useState<MainRecord | null>(null);
  const [deleting, setDeleting] = React.useState<MainRecord[] | null>(null);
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
    agent: filters.agent,
    district: filters.district,
    division: filters.division,
    riskCheck: filters.riskCheck,
    isdOsd: filters.isdOsd,
    hasIssue: filters.hasIssue,
    issueStatus: filters.issueStatus,
    minPrice: filters.minPrice,
    maxPrice: filters.maxPrice,
    minCod: filters.minCod,
    maxCod: filters.maxCod,
    minQuantity: filters.minQuantity,
    maxQuantity: filters.maxQuantity,
  };

  const listQuery = useQuery({
    queryKey: ['main-records', table.query.page, table.query.pageSize, filterParams],
    queryFn: () => mainService.list({ ...filterParams, page: table.query.page, pageSize: table.query.pageSize }),
    placeholderData: keepPreviousData,
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['main-records'] });

  const onCellEdit = async (row: MainRecord, columnId: string, value: string) => {
    try {
      const res = await mainService.update(row.id, { [columnId]: value });
      queryClient.setQueriesData<{ data: MainRecord[] }>({ queryKey: ['main-records'] }, (old) =>
        old ? { ...old, data: old.data.map((r) => (r.id === row.id ? res.data : r)) } : old,
      );
      (res.warnings ?? []).forEach((w) => toast.warning(w));
      toast.success('Saved', { autoClose: 1500 });
      // Customer-level fields (name, phone, LD, Risk Check) change other rows of the same customer.
      if (['name', 'phone', 'ld', 'riskCheck'].includes(columnId)) void refresh();
    } catch (e) {
      throw new Error(errorMessage(e));
    }
  };

  const columns = React.useMemo(
    () =>
      mainColumns({
        onView: setViewing,
        onEdit: (r) => {
          setViewing(null);
          setEditing(r);
          setFormOpen(true);
        },
        onDelete: (r) => setDeleting([r]),
        canEdit: can('main.update'),
        canDelete: can('main.delete'),
      }),
    [can],
  );

  const moreActive = [filters.hasIssue, filters.minPrice, filters.maxPrice, filters.minCod, filters.maxCod, filters.minQuantity, filters.maxQuantity].filter(Boolean).length + (filters.issueStatus.length ? 1 : 0);
  const anyFilter = Boolean(table.search) || JSON.stringify(filters) !== JSON.stringify(NO_FILTERS);

  const confirmDelete = async () => {
    if (!deleting) return;
    try {
      const ids = deleting.map((r) => r.id);
      const res = ids.length === 1 ? await mainService.remove(ids[0]) : await mainService.bulkDelete(ids);
      toast.success(res.message);
      table.clearSelection();
      void refresh();
    } catch (e) {
      toast.error(errorMessage(e));
      throw e;
    }
  };

  const selectedRows = (ids: string[]) => {
    const byId = new Map((listQuery.data?.data ?? []).map((r) => [r.id, r]));
    return ids.map((id) => byId.get(id) ?? ({ id } as MainRecord));
  };

  return (
    <>
      <PageHeader
        title="Main Data Management"
        description="Every invoice with its customer and issue, joined from the central database. Double-click a cell to edit it."
        actions={
          <>
            {can('main.import') && (
              <Button variant="outline" onClick={() => setImportOpen(true)}>
                <Upload /> Bulk upload
              </Button>
            )}
            {can('main.create') && (
              <Button
                onClick={() => {
                  setEditing(null);
                  setFormOpen(true);
                }}
              >
                <Plus /> Add record
              </Button>
            )}
          </>
        }
      />

      <DataTable
        id="main-data"
        columns={columns}
        data={listQuery.data?.data}
        meta={listQuery.data?.meta}
        state={table}
        isLoading={listQuery.isLoading}
        isFetching={listQuery.isFetching}
        defaultPinned={['customerId', 'invoice']}
        defaultHidden={['dc', 'advance']}
        onCellEdit={can('main.update') ? onCellEdit : undefined}
        onRowDoubleClick={setViewing}
        emptyMessage={anyFilter ? 'No records match the current search or filters' : 'No records yet. Add a record or use Bulk upload.'}
        toolbar={
          <>
            <SearchInput value={table.search} onChange={table.setSearch} placeholder="Search ID, invoice, name, phone, issue…" />
            <DateRangeFilter value={filters.dates} onChange={(dates) => setFilters({ dates })} />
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
            {options.agents.length > 0 && (
              <MultiSelectFilter label="Agent" options={options.agents} value={filters.agent} onChange={(agent) => setFilters({ agent })} />
            )}
            <MoreFilters
              activeCount={moreActive}
              onClear={() => setFilters({ hasIssue: undefined, issueStatus: [], minPrice: undefined, maxPrice: undefined, minCod: undefined, maxCod: undefined, minQuantity: undefined, maxQuantity: undefined })}
            >
              <SelectFilter
                label="Issue"
                className="w-full"
                value={filters.hasIssue}
                onChange={(hasIssue) => setFilters({ hasIssue })}
                options={[
                  { label: 'With issue', value: 'yes' },
                  { label: 'Without issue', value: 'no' },
                ]}
              />
              <MultiSelectFilter
                label="Issue status"
                value={filters.issueStatus}
                onChange={(issueStatus) => setFilters({ issueStatus })}
                options={[
                  { label: 'Open', value: 'OPEN' },
                  { label: 'In progress', value: 'IN_PROGRESS' },
                  { label: 'Resolved', value: 'RESOLVED' },
                  { label: 'Closed', value: 'CLOSED' },
                ]}
              />
              <RangeFields label="Price" min={filters.minPrice} max={filters.maxPrice} onChange={(minPrice, maxPrice) => setFilters({ minPrice, maxPrice })} />
              <RangeFields label="COD" min={filters.minCod} max={filters.maxCod} onChange={(minCod, maxCod) => setFilters({ minCod, maxCod })} />
              <RangeFields label="Quantity" min={filters.minQuantity} max={filters.maxQuantity} onChange={(minQuantity, maxQuantity) => setFilters({ minQuantity, maxQuantity })} />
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
          can('main.export') && (
            <ExportMenu onExport={mainService.export} filters={filterParams} selectedIds={table.selectedIds} filteredCount={listQuery.data?.meta.total} />
          )
        }
        selectionActions={(ids) =>
          can('main.delete') && (
            <Button variant="destructive" size="sm" onClick={() => setDeleting(selectedRows(ids))}>
              <Trash2 /> Delete {pluralize(ids.length, 'record')}
            </Button>
          )
        }
      />

      <MainRecordForm
        open={formOpen}
        onOpenChange={setFormOpen}
        record={editing}
        onSaved={() => {
          void refresh();
          void queryClient.invalidateQueries({ queryKey: ['filter-options'] });
        }}
      />
      <MainRecordSheet
        record={viewing}
        onOpenChange={(o) => !o && setViewing(null)}
        canEdit={can('main.update')}
        onEdit={(r) => {
          setViewing(null);
          setEditing(r);
          setFormOpen(true);
        }}
      />
      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(o) => !o && setDeleting(null)}
        destructive
        title={deleting && deleting.length > 1 ? `Delete ${deleting.length} records?` : 'Delete this record?'}
        description={
          deleting && deleting.length === 1 && deleting[0].invoice
            ? `Invoice ${deleting[0].invoice} and its linked issues will be permanently deleted. The customer profile is kept.`
            : 'The selected invoices and their linked issues will be permanently deleted. Customer profiles are kept.'
        }
        confirmLabel="Delete"
        onConfirm={confirmDelete}
      />
      <ImportWizard module="main" open={importOpen} onOpenChange={setImportOpen} onCompleted={refresh} />
    </>
  );
}
