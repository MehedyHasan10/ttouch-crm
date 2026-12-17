'use client';

import * as React from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { auditService, userService } from '@/services/modules';
import type { QueryParams } from '@/services/api-client';
import { useAuth } from '@/providers/auth-provider';
import { useTableState } from '@/hooks/use-table-state';
import { DataTable } from '@/components/data-table/data-table';
import { PageHeader } from '@/components/shared/page-header';
import { DateRangeFilter, ResetFiltersButton, SearchInput, SelectFilter, type DateRange } from '@/components/shared/filters';
import { NoAccess } from '@/components/admin/no-access';
import { actionLabel, auditColumns, entityLabel } from '@/components/admin/audit-columns';
import { AuditLogSheet } from '@/components/admin/audit-log-sheet';
import type { AuditLog } from '@/types/api';

interface Filters {
  dates: DateRange;
  userId?: string;
  entity?: string;
  action?: string;
}

const NO_FILTERS: Filters = { dates: {} };

export default function ActivityLogsPage() {
  const { can } = useAuth();
  const allowed = can('audit.view');
  const canListUsers = can('users.manage');
  const table = useTableState({ id: 'activity-logs' });
  const [filters, setFiltersRaw] = React.useState<Filters>(NO_FILTERS);
  const [viewing, setViewing] = React.useState<AuditLog | null>(null);

  const setFilters = (patch: Partial<Filters>) => {
    setFiltersRaw((f) => ({ ...f, ...patch }));
    table.setPage(1);
  };

  const params: QueryParams = {
    search: table.query.search,
    userId: filters.userId,
    entity: filters.entity,
    action: filters.action,
    dateFrom: filters.dates.from,
    dateTo: filters.dates.to,
  };

  const listQuery = useQuery({
    queryKey: ['audit-logs', table.query.page, table.query.pageSize, params],
    queryFn: () => auditService.list({ ...params, page: table.query.page, pageSize: table.query.pageSize }),
    placeholderData: keepPreviousData,
    enabled: allowed,
  });
  const optionsQuery = useQuery({ queryKey: ['audit-filters'], queryFn: () => auditService.filters().then((r) => r.data), enabled: allowed, staleTime: 60_000 });
  const usersQuery = useQuery({ queryKey: ['users'], queryFn: () => userService.list().then((r) => r.data), enabled: allowed && canListUsers });

  const columns = React.useMemo(() => auditColumns({ onView: setViewing }), []);

  if (!allowed) return <NoAccess title="Activity Logs" permission="audit.view" />;

  const anyFilter = Boolean(table.search) || JSON.stringify(filters) !== JSON.stringify(NO_FILTERS);

  return (
    <>
      <PageHeader title="Activity Logs" description="Who did what and when: sign-ins, record changes, merges, imports and exports. Newest first. Double-click a row for details." />

      <DataTable
        id="activity-logs"
        columns={columns}
        data={listQuery.data?.data}
        meta={listQuery.data?.meta}
        state={table}
        isLoading={listQuery.isLoading}
        isFetching={listQuery.isFetching}
        enableSelection={false}
        defaultPinned={['createdAt']}
        onRowDoubleClick={setViewing}
        emptyMessage={anyFilter ? 'No activity matches the current search or filters' : 'No activity recorded yet'}
        toolbar={
          <>
            <SearchInput value={table.search} onChange={table.setSearch} placeholder="Search summary, user, record ID…" />
            {canListUsers && (
              <SelectFilter
                label="User"
                value={filters.userId}
                onChange={(userId) => setFilters({ userId })}
                options={(usersQuery.data ?? []).map((u) => ({ label: u.name, value: u.id }))}
              />
            )}
            <SelectFilter
              label="Entity"
              value={filters.entity}
              onChange={(entity) => setFilters({ entity })}
              options={(optionsQuery.data?.entities ?? []).map((e) => ({ label: entityLabel(e), value: e }))}
            />
            <SelectFilter
              label="Action"
              value={filters.action}
              onChange={(action) => setFilters({ action })}
              options={(optionsQuery.data?.actions ?? []).map((a) => ({ label: actionLabel(a), value: a }))}
            />
            <DateRangeFilter value={filters.dates} onChange={(dates) => setFilters({ dates })} />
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

      <AuditLogSheet log={viewing} onOpenChange={(o) => !o && setViewing(null)} />
    </>
  );
}
