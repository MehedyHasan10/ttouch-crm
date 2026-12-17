import * as React from 'react';
import type { RowSelectionState, SortingState } from '@tanstack/react-table';
import { usePersistentState } from './use-persistent-state';
import { useDebounce } from './use-debounce';

export interface TableStateOptions {
  /** Unique id; used to persist page size and column preferences. */
  id: string;
  defaultSort?: { id: string; desc: boolean };
  defaultPageSize?: number;
}

/**
 * Server-side table state: pagination, sorting, search and row selection.
 * `query` is ready to pass to a list endpoint.
 */
export function useTableState({ id, defaultSort, defaultPageSize = 25 }: TableStateOptions) {
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSizeRaw] = usePersistentState<number>(`crm.table.${id}.pageSize`, defaultPageSize);
  const [sorting, setSortingRaw] = React.useState<SortingState>(defaultSort ? [defaultSort] : []);
  const [search, setSearchRaw] = React.useState('');
  const [rowSelection, setRowSelection] = React.useState<RowSelectionState>({});
  const debouncedSearch = useDebounce(search.trim(), 350);

  // Any change in what is being listed returns to the first page.
  const setPageSize = React.useCallback((n: number) => {
    setPageSizeRaw(n);
    setPage(1);
  }, [setPageSizeRaw]);
  const setSorting = React.useCallback((updater: React.SetStateAction<SortingState>) => {
    setSortingRaw(updater);
    setPage(1);
  }, []);
  const setSearch = React.useCallback((value: string) => {
    setSearchRaw(value);
    setPage(1);
  }, []);

  const sort = sorting[0];
  const query = React.useMemo(
    () => ({
      page,
      pageSize,
      search: debouncedSearch || undefined,
      sortBy: sort?.id,
      sortDir: sort ? (sort.desc ? 'desc' : 'asc') : undefined,
    }),
    [page, pageSize, debouncedSearch, sort],
  );

  const selectedIds = React.useMemo(() => Object.keys(rowSelection).filter((k) => rowSelection[k]), [rowSelection]);
  const clearSelection = React.useCallback(() => setRowSelection({}), []);

  return {
    page,
    setPage,
    pageSize,
    setPageSize,
    sorting,
    setSorting,
    search,
    setSearch,
    debouncedSearch,
    rowSelection,
    setRowSelection,
    selectedIds,
    clearSelection,
    query,
  };
}

export type TableState = ReturnType<typeof useTableState>;
