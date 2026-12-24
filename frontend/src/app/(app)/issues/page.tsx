'use client';

import * as React from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-toastify';
import { ChevronDown, ListChecks, Loader2, Plus, Trash2, Upload } from 'lucide-react';
import { issueService } from '@/services/modules';
import { errorMessage, type QueryParams } from '@/services/api-client';
import { useAuth } from '@/providers/auth-provider';
import { useTableState } from '@/hooks/use-table-state';
import { useFilterOptions } from '@/hooks/use-filter-options';
import { pluralize } from '@/lib/format';
import { ISSUE_STATUS } from '@/lib/constants';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { DataTable } from '@/components/data-table/data-table';
import { PageHeader } from '@/components/shared/page-header';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { ExportMenu } from '@/components/shared/export-menu';
import { ImportWizard } from '@/components/shared/import-wizard';
import { IssueStatusBadge } from '@/components/shared/badges';
import { DateRangeFilter, MultiSelectFilter, ResetFiltersButton, SearchInput, SelectFilter, type DateRange } from '@/components/shared/filters';
import { issueColumns, PRIORITY_OPTIONS, STATUS_OPTIONS } from '@/components/issues/issue-columns';
import { IssueForm } from '@/components/issues/issue-form';
import { IssueSheet } from '@/components/issues/issue-sheet';
import { IssueSummaryPanel } from '@/components/issues/issue-summary';
import { useAssignableUsers } from '@/components/issues/use-assignable-users';
import type { Issue, IssueStatus, Paginated } from '@/types/api';

interface Filters {
  dates: DateRange;
  status: string[];
  priority: string[];
  hasInvoice?: string;
  assignedTo?: string;
  agent: string[];
}

const NO_FILTERS: Filters = { dates: {}, status: [], priority: [], agent: [] };
const STATUSES = Object.keys(ISSUE_STATUS) as IssueStatus[];
/** Columns whose id differs from the API field. */
const API_FIELD: Record<string, string> = { assignedTo: 'assignedToId' };
/** Edits that change summary counts. */
const SUMMARY_FIELDS = ['status', 'priority', 'assignedTo', 'date'];

export default function IssuesPage() {
  const { can, user } = useAuth();
  const queryClient = useQueryClient();
  const filterOptions = useFilterOptions();
  const table = useTableState({ id: 'issues', defaultSort: { id: 'date', desc: true } });
  const [filters, setFiltersRaw] = React.useState<Filters>(NO_FILTERS);
  const [formOpen, setFormOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<Issue | null>(null);
  const [viewing, setViewing] = React.useState<Issue | null>(null);
  const [deleting, setDeleting] = React.useState<Issue[] | null>(null);
  const [importOpen, setImportOpen] = React.useState(false);
  const [bulkBusy, setBulkBusy] = React.useState(false);
  const assignees = useAssignableUsers(can('issues.view'));
  const { setSearch, setPage } = table;

  // Deep links such as /issues?search=INV-1001&status=OPEN,IN_PROGRESS&assignedTo=me.
  React.useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const search = params.get('search');
    if (search) setSearch(search);
    const status = (params.get('status') ?? '')
      .split(',')
      .map((s) => s.trim().toUpperCase())
      .filter((s) => (STATUSES as string[]).includes(s));
    const assignedTo = params.get('assignedTo') ?? undefined;
    if (status.length || assignedTo) setFiltersRaw((f) => ({ ...f, status, assignedTo }));
  }, [setSearch]);

  const setFilters = (patch: Partial<Filters>) => {
    setFiltersRaw((f) => ({ ...f, ...patch }));
    setPage(1);
  };

  const scopeParams: QueryParams = {
    search: table.query.search,
    dateFrom: filters.dates.from,
    dateTo: filters.dates.to,
    status: filters.status,
    priority: filters.priority,
    hasInvoice: filters.hasInvoice,
    assignedTo: filters.assignedTo,
    agent: filters.agent,
  };
  const filterParams: QueryParams = { ...scopeParams, sortBy: table.query.sortBy, sortDir: table.query.sortDir };
  // Status counts are always shown for every status, so the summary ignores the status filter.
  const summaryParams: QueryParams = { ...scopeParams, status: undefined };

  const listQuery = useQuery({
    queryKey: ['issues', table.query.page, table.query.pageSize, filterParams],
    queryFn: () => issueService.list({ ...filterParams, page: table.query.page, pageSize: table.query.pageSize }),
    placeholderData: keepPreviousData,
  });

  const summaryQuery = useQuery({
    queryKey: ['issues-summary', summaryParams],
    queryFn: () => issueService.summary(summaryParams).then((r) => r.data),
    placeholderData: keepPreviousData,
  });

  const refresh = () =>
    Promise.all([queryClient.invalidateQueries({ queryKey: ['issues'] }), queryClient.invalidateQueries({ queryKey: ['issues-summary'] })]);

  /** Sales (issue counts), Main Data (first issue per invoice) and customer profiles show issues too. */
  const invalidateRelated = () => {
    void queryClient.invalidateQueries({ queryKey: ['sales'] });
    void queryClient.invalidateQueries({ queryKey: ['sale-detail'] });
    void queryClient.invalidateQueries({ queryKey: ['main-records'] });
    void queryClient.invalidateQueries({ queryKey: ['customers'] });
  };

  const replaceCached = (updated: Issue) => {
    queryClient.setQueriesData<Paginated<Issue>>({ queryKey: ['issues'] }, (old) =>
      old && Array.isArray(old.data) ? { ...old, data: old.data.map((i) => (i.id === updated.id ? updated : i)) } : old,
    );
  };

  const onCellEdit = async (row: Issue, columnId: string, value: string) => {
    try {
      const field = API_FIELD[columnId] ?? columnId;
      const res = await issueService.update(row.id, { [field]: field === 'assignedToId' ? value || null : value });
      replaceCached(res.data);
      toast.success('Saved', { autoClose: 1500 });
      if (SUMMARY_FIELDS.includes(columnId)) void queryClient.invalidateQueries({ queryKey: ['issues-summary'] });
      invalidateRelated();
    } catch (e) {
      throw new Error(errorMessage(e));
    }
  };

  const openEdit = (i: Issue) => {
    setViewing(null);
    setEditing(i);
    setFormOpen(true);
  };

  const canEdit = can('issues.update');
  const canDelete = can('issues.delete');
  const columns = React.useMemo(
    () => issueColumns({ onView: setViewing, onEdit: openEdit, onDelete: (i) => setDeleting([i]), canEdit, canDelete, assignees }),
    [canEdit, canDelete, assignees],
  );

  const anyFilter = Boolean(table.search) || JSON.stringify(filters) !== JSON.stringify(NO_FILTERS);

  const confirmDelete = async () => {
    if (!deleting) return;
    try {
      const ids = deleting.map((i) => i.id);
      const res = ids.length === 1 ? await issueService.remove(ids[0]) : await issueService.bulkDelete(ids);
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
    const byId = new Map((listQuery.data?.data ?? []).map((i) => [i.id, i]));
    return ids.map((id) => byId.get(id) ?? ({ id } as Issue));
  };

  /** Changes the status of the selected issues a few at a time and reports the outcome. */
  const bulkStatus = async (ids: string[], status: IssueStatus) => {
    setBulkBusy(true);
    const label = ISSUE_STATUS[status].label;
    const toastId = toast.loading(`Updating ${pluralize(ids.length, 'issue')}…`);
    let ok = 0;
    const failures: string[] = [];
    for (let i = 0; i < ids.length; i += 5) {
      const results = await Promise.allSettled(ids.slice(i, i + 5).map((id) => issueService.update(id, { status })));
      for (const r of results) {
        if (r.status === 'fulfilled') ok += 1;
        else failures.push(errorMessage(r.reason));
      }
    }
    toast.update(toastId, {
      render: failures.length
        ? `${pluralize(ok, 'issue')} marked ${label}; ${failures.length} failed (${failures[0]})`
        : `${pluralize(ok, 'issue')} marked ${label}`,
      type: failures.length ? (ok ? 'warning' : 'error') : 'success',
      isLoading: false,
      autoClose: failures.length ? 6000 : 3000,
    });
    setBulkBusy(false);
    if (!failures.length) table.clearSelection();
    void refresh();
    invalidateRelated();
  };

  const assignedOptions = [
    { label: 'Me', value: 'me' },
    { label: 'Unassigned', value: 'unassigned' },
    ...assignees.filter((u) => u.id !== user.id).map((u) => ({ label: u.name, value: u.id })),
  ];

  return (
    <>
      <PageHeader
        title="Issues"
        description="Customer complaints and requests, linked to invoices and customers. Double-click a cell to edit it, or click a status card to filter."
        actions={
          <>
            {can('issues.import') && (
              <Button variant="outline" onClick={() => setImportOpen(true)}>
                <Upload /> Bulk upload
              </Button>
            )}
            {can('issues.create') && (
              <Button
                onClick={() => {
                  setEditing(null);
                  setFormOpen(true);
                }}
              >
                <Plus /> New issue
              </Button>
            )}
          </>
        }
      />

      <IssueSummaryPanel
        summary={summaryQuery.data}
        loading={summaryQuery.isLoading}
        status={filters.status}
        priority={filters.priority}
        onStatusChange={(status) => setFilters({ status })}
        onPriorityChange={(priority) => setFilters({ priority })}
      />

      <DataTable
        id="issues"
        columns={columns}
        data={listQuery.data?.data}
        meta={listQuery.data?.meta}
        state={table}
        isLoading={listQuery.isLoading}
        isFetching={listQuery.isFetching}
        defaultPinned={['issueId']}
        defaultHidden={['note', 'resolvedAt', 'createdAt']}
        onCellEdit={canEdit ? onCellEdit : undefined}
        onRowDoubleClick={setViewing}
        emptyMessage={anyFilter ? 'No issues match the current search or filters' : 'No issues yet. Log an issue or use Bulk upload.'}
        toolbar={
          <>
            <SearchInput value={table.search} onChange={table.setSearch} placeholder="Search issue, CR, invoice, customer…" />
            <DateRangeFilter value={filters.dates} onChange={(dates) => setFilters({ dates })} />
            <MultiSelectFilter label="Status" options={STATUS_OPTIONS} value={filters.status} onChange={(status) => setFilters({ status })} />
            <MultiSelectFilter label="Priority" options={PRIORITY_OPTIONS} value={filters.priority} onChange={(priority) => setFilters({ priority })} />
            {filterOptions.agents.length > 0 && (
              <MultiSelectFilter label="Agent" options={filterOptions.agents} value={filters.agent} onChange={(agent) => setFilters({ agent })} />
            )}
            <SelectFilter
              label="Invoice"
              value={filters.hasInvoice}
              onChange={(hasInvoice) => setFilters({ hasInvoice })}
              options={[
                { label: 'Linked to invoice', value: 'yes' },
                { label: 'No invoice', value: 'no' },
              ]}
            />
            <SelectFilter label="Assigned" value={filters.assignedTo} onChange={(assignedTo) => setFilters({ assignedTo })} options={assignedOptions} />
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
          can('issues.export') && (
            <ExportMenu onExport={issueService.export} filters={filterParams} selectedIds={table.selectedIds} filteredCount={listQuery.data?.meta.total} />
          )
        }
        selectionActions={(ids) => (
          <>
            {canEdit && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm" disabled={bulkBusy}>
                    {bulkBusy ? <Loader2 className="animate-spin" /> : <ListChecks />}
                    Change status
                    <ChevronDown className="size-3.5 opacity-60" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuLabel className="text-muted-foreground text-xs font-medium">Set {pluralize(ids.length, 'issue')} to</DropdownMenuLabel>
                  {STATUSES.map((s) => (
                    <DropdownMenuItem key={s} onClick={() => void bulkStatus(ids, s)}>
                      <IssueStatusBadge status={s} />
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            {canDelete && (
              <Button variant="destructive" size="sm" onClick={() => setDeleting(selectedRows(ids))}>
                <Trash2 /> Delete {pluralize(ids.length, 'issue')}
              </Button>
            )}
          </>
        )}
      />

      <IssueForm
        open={formOpen}
        onOpenChange={setFormOpen}
        issue={editing}
        onSaved={() => {
          void refresh();
          invalidateRelated();
        }}
      />
      <IssueSheet
        issue={viewing}
        onOpenChange={(o) => !o && setViewing(null)}
        canEdit={canEdit}
        onEdit={openEdit}
        onChanged={(updated) => {
          setViewing(updated);
          replaceCached(updated);
          void queryClient.invalidateQueries({ queryKey: ['issues-summary'] });
          invalidateRelated();
        }}
      />
      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(o) => !o && setDeleting(null)}
        destructive
        title={deleting && deleting.length > 1 ? `Delete ${deleting.length} issues?` : 'Delete this issue?'}
        description={
          deleting && deleting.length === 1 && deleting[0].issueId
            ? `Issue ${deleting[0].issueId} will be permanently deleted. The customer and invoice are kept.`
            : 'The selected issues will be permanently deleted. Customers and invoices are kept.'
        }
        confirmLabel="Delete"
        onConfirm={confirmDelete}
      />
      <ImportWizard
        module="issues"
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
