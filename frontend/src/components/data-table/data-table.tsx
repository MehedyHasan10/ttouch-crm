'use client';

import * as React from 'react';
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type Column,
  type ColumnDef,
  type ColumnOrderState,
  type ColumnPinningState,
  type ColumnSizingState,
  type OnChangeFn,
  type VisibilityState,
} from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ArrowUpDown, Inbox, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatNumber } from '@/lib/format';
import { usePersistentState, clearPersistentState } from '@/hooks/use-persistent-state';
import type { TableState } from '@/hooks/use-table-state';
import type { PageMeta } from '@/types/api';
import { Checkbox } from '@/components/ui/checkbox';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { EditableCell } from './editable-cell';
import { ColumnSettings } from './column-settings';
import { DataTablePagination } from './pagination';
import type { TablePrefs } from './types';

export interface DataTableProps<TData extends { id: string }> {
  /** Unique id used to persist column preferences. */
  id: string;
  columns: ColumnDef<TData, unknown>[];
  data: TData[] | undefined;
  meta?: PageMeta;
  state: TableState;
  isLoading?: boolean;
  isFetching?: boolean;
  enableSelection?: boolean;
  rowNumbers?: boolean;
  /** Column ids frozen on the left by default. */
  defaultPinned?: string[];
  /** Column ids hidden by default. */
  defaultHidden?: string[];
  /** Enables inline editing for columns that declare `meta.editor`. */
  onCellEdit?: (row: TData, columnId: string, value: string) => Promise<void>;
  onRowDoubleClick?: (row: TData) => void;
  toolbar?: React.ReactNode;
  actions?: React.ReactNode;
  selectionActions?: (ids: string[], clear: () => void) => React.ReactNode;
  emptyMessage?: React.ReactNode;
  className?: string;
}

function pinStyles<TData>(column: Column<TData>, header = false): React.CSSProperties {
  const pinned = column.getIsPinned();
  return {
    width: column.getSize(),
    minWidth: column.getSize(),
    maxWidth: column.getSize(),
    ...(pinned
      ? {
          position: 'sticky',
          left: pinned === 'left' ? column.getStart('left') : undefined,
          right: pinned === 'right' ? column.getAfter('right') : undefined,
          zIndex: header ? 4 : 2,
        }
      : header
        ? { zIndex: 3 }
        : {}),
  };
}

export function DataTable<TData extends { id: string }>({
  id,
  columns,
  data,
  meta,
  state,
  isLoading,
  isFetching,
  enableSelection = true,
  rowNumbers = true,
  defaultPinned = [],
  defaultHidden = [],
  onCellEdit,
  onRowDoubleClick,
  toolbar,
  actions,
  selectionActions,
  emptyMessage = 'No records found',
  className,
}: DataTableProps<TData>) {
  const prefsKey = `crm.table.${id}.prefs`;
  const defaults = React.useMemo<TablePrefs>(
    () => ({
      columnVisibility: Object.fromEntries(defaultHidden.map((c) => [c, false])),
      columnSizing: {},
      columnOrder: [],
      columnPinning: { left: ['__select', '__index', ...defaultPinned], right: ['actions'] },
    }),
    [],
  );
  const [prefs, setPrefs] = usePersistentState<TablePrefs>(prefsKey, defaults);
  const [editing, setEditing] = React.useState<{ rowId: string; columnId: string } | null>(null);

  const allColumns = React.useMemo<ColumnDef<TData, unknown>[]>(() => {
    const system: ColumnDef<TData, unknown>[] = [];
    if (enableSelection) {
      system.push({
        id: '__select',
        size: 36,
        enableResizing: false,
        enableHiding: false,
        enableSorting: false,
        header: ({ table }) => (
          <Checkbox
            checked={table.getIsAllPageRowsSelected() ? true : table.getIsSomePageRowsSelected() ? 'indeterminate' : false}
            onCheckedChange={(v) => table.toggleAllPageRowsSelected(v === true)}
            aria-label="Select all rows on this page"
          />
        ),
        cell: ({ row }) => <Checkbox checked={row.getIsSelected()} onCheckedChange={(v) => row.toggleSelected(v === true)} aria-label="Select row" />,
      });
    }
    if (rowNumbers) {
      system.push({
        id: '__index',
        size: 52,
        enableResizing: false,
        enableHiding: false,
        enableSorting: false,
        header: () => <span className="text-muted-foreground">#</span>,
        cell: ({ row }) => <span className="text-muted-foreground tabular text-xs">{formatNumber((state.page - 1) * state.pageSize + row.index + 1)}</span>,
      });
    }
    return [...system, ...columns];
  }, [columns, enableSelection, rowNumbers, state.page, state.pageSize]);

  const update =
    <K extends keyof TablePrefs>(key: K): OnChangeFn<TablePrefs[K]> =>
    (updater) =>
      setPrefs((p) => ({ ...p, [key]: typeof updater === 'function' ? (updater as (old: TablePrefs[K]) => TablePrefs[K])(p[key]) : updater }));

  const table = useReactTable({
    data: data ?? [],
    columns: allColumns,
    getRowId: (row) => row.id,
    state: {
      sorting: state.sorting,
      rowSelection: state.rowSelection,
      columnVisibility: prefs.columnVisibility as VisibilityState,
      columnSizing: prefs.columnSizing as ColumnSizingState,
      columnOrder: prefs.columnOrder as ColumnOrderState,
      columnPinning: prefs.columnPinning as ColumnPinningState,
    },
    defaultColumn: { size: 140, minSize: 60, maxSize: 800 },
    manualPagination: true,
    manualSorting: true,
    enableMultiSort: false,
    enableSortingRemoval: true,
    sortDescFirst: false,
    pageCount: meta?.totalPages ?? -1,
    enableRowSelection: enableSelection,
    enableColumnResizing: true,
    columnResizeMode: 'onChange',
    onSortingChange: state.setSorting,
    onRowSelectionChange: state.setRowSelection,
    onColumnVisibilityChange: update('columnVisibility'),
    onColumnSizingChange: update('columnSizing'),
    onColumnOrderChange: update('columnOrder'),
    onColumnPinningChange: update('columnPinning'),
    getCoreRowModel: getCoreRowModel(),
  });

  const resetPrefs = () => {
    clearPersistentState(prefsKey);
    setPrefs(defaults);
  };

  const rows = table.getRowModel().rows;
  const visibleColumns = table.getVisibleLeafColumns();
  const selectedCount = state.selectedIds.length;

  return (
    <div className={cn('flex min-h-0 flex-col gap-3', className)}>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">{toolbar}</div>
        <div className="flex flex-wrap items-center gap-2">
          {actions}
          <ColumnSettings table={table} onReset={resetPrefs} />
        </div>
      </div>

      {selectedCount > 0 && (
        <div className="bg-primary/8 border-primary/20 flex flex-wrap items-center gap-2 rounded-md border px-3 py-1.5 text-sm">
          <span className="font-medium">{formatNumber(selectedCount)} selected</span>
          <Button variant="ghost" size="xs" onClick={state.clearSelection}>
            <X className="size-3" /> Clear
          </Button>
          <div className="ml-auto flex flex-wrap items-center gap-2">{selectionActions?.(state.selectedIds, state.clearSelection)}</div>
        </div>
      )}

      <div className="bg-card relative min-h-0 overflow-hidden rounded-lg border">
        {isFetching && !isLoading && <div className="bg-primary/70 absolute inset-x-0 top-0 z-10 h-0.5 animate-pulse" />}
        <div className="scrollbar-thin max-h-[calc(100dvh-16rem)] min-h-[240px] overflow-auto">
          <table className="border-separate border-spacing-0 text-sm" style={{ width: table.getTotalSize(), minWidth: '100%', tableLayout: 'fixed' }}>
            <thead>
              {table.getHeaderGroups().map((group) => (
                <tr key={group.id}>
                  {group.headers.map((header) => {
                    const column = header.column;
                    const sorted = column.getIsSorted();
                    const align = column.columnDef.meta?.align;
                    return (
                      <th
                        key={header.id}
                        style={pinStyles(column, true)}
                        className={cn(
                          'bg-grid-header text-muted-foreground group/th sticky top-0 h-9 border-r border-b px-2 text-left text-xs font-semibold tracking-wide whitespace-nowrap select-none',
                          column.getIsLastColumn('left') && 'border-r-2',
                          align === 'right' && 'text-right',
                          align === 'center' && 'text-center',
                        )}
                        aria-sort={sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : undefined}
                      >
                        {header.isPlaceholder ? null : column.getCanSort() ? (
                          <button
                            type="button"
                            onClick={column.getToggleSortingHandler()}
                            className={cn('hover:text-foreground inline-flex max-w-full items-center gap-1', align === 'right' && 'flex-row-reverse')}
                            title="Sort"
                          >
                            <span className="truncate">{flexRender(column.columnDef.header, header.getContext())}</span>
                            {sorted === 'asc' ? (
                              <ArrowUp className="text-primary size-3.5 shrink-0" />
                            ) : sorted === 'desc' ? (
                              <ArrowDown className="text-primary size-3.5 shrink-0" />
                            ) : (
                              <ArrowUpDown className="size-3 shrink-0 opacity-0 group-hover/th:opacity-60" />
                            )}
                          </button>
                        ) : (
                          <div className={cn('flex items-center', align === 'right' && 'justify-end', align === 'center' && 'justify-center')}>
                            {flexRender(column.columnDef.header, header.getContext())}
                          </div>
                        )}
                        {column.getCanResize() && (
                          <div
                            onMouseDown={header.getResizeHandler()}
                            onTouchStart={header.getResizeHandler()}
                            onDoubleClick={() => column.resetSize()}
                            className={cn(
                              'hover:bg-primary/40 absolute top-0 right-0 h-full w-1.5 cursor-col-resize touch-none',
                              column.getIsResizing() && 'bg-primary',
                            )}
                            role="separator"
                            aria-label={`Resize ${column.columnDef.meta?.label ?? column.id}`}
                          />
                        )}
                      </th>
                    );
                  })}
                </tr>
              ))}
            </thead>
            <tbody>
              {isLoading ? (
                Array.from({ length: Math.min(state.pageSize, 12) }).map((_, i) => (
                  <tr key={i}>
                    {visibleColumns.map((c) => (
                      <td key={c.id} style={pinStyles(c)} className="bg-card border-r border-b px-2 py-2">
                        <Skeleton className="h-4 w-full" />
                      </td>
                    ))}
                  </tr>
                ))
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={visibleColumns.length} className="h-48 text-center">
                    <div className="text-muted-foreground sticky left-0 flex w-[min(100vw-4rem,100%)] flex-col items-center gap-2 text-sm">
                      <Inbox className="size-8 opacity-40" />
                      {emptyMessage}
                    </div>
                  </td>
                </tr>
              ) : (
                rows.map((row) => {
                  const selected = row.getIsSelected();
                  return (
                    <tr
                      key={row.id}
                      className="group/row"
                      data-state={selected ? 'selected' : undefined}
                      onDoubleClick={(e) => {
                        if ((e.target as HTMLElement).closest('[data-editable="true"],button,input,select,textarea,a')) return;
                        onRowDoubleClick?.(row.original);
                      }}
                    >
                      {row.getVisibleCells().map((cell) => {
                        const column = cell.column;
                        const metaDef = column.columnDef.meta;
                        const editor = onCellEdit ? metaDef?.editor : undefined;
                        const editable = Boolean(editor && (editor.isEditable?.(row.original) ?? true));
                        const isEditing = editing?.rowId === row.id && editing.columnId === column.id;
                        return (
                          <td
                            key={cell.id}
                            style={pinStyles(column)}
                            data-editable={editable || undefined}
                            onDoubleClick={editable ? () => setEditing({ rowId: row.id, columnId: column.id }) : undefined}
                            onKeyDown={
                              editable
                                ? (e) => {
                                    if ((e.key === 'Enter' || e.key === 'F2') && !isEditing) setEditing({ rowId: row.id, columnId: column.id });
                                  }
                                : undefined
                            }
                            tabIndex={editable ? 0 : undefined}
                            title={editable && !isEditing ? 'Double-click to edit' : undefined}
                            className={cn(
                              'h-9 overflow-hidden border-r border-b px-2 py-1 text-ellipsis whitespace-nowrap',
                              selected ? 'bg-grid-row-selected' : 'bg-card group-hover/row:bg-grid-row-hover',
                              column.getIsLastColumn('left') && 'border-r-2',
                              metaDef?.align === 'right' && 'text-right tabular',
                              metaDef?.align === 'center' && 'text-center',
                              editable && 'focus:ring-primary/60 cursor-cell focus:ring-2 focus:outline-none focus:ring-inset',
                              isEditing && 'overflow-visible',
                              metaDef?.cellClassName,
                            )}
                          >
                            {isEditing && editor ? (
                              <EditableCell
                                row={row.original}
                                editor={editor}
                                initialValue={editor.getValue?.(row.original) ?? String((row.original as Record<string, unknown>)[column.id] ?? '')}
                                onCancel={() => setEditing(null)}
                                onSave={async (value) => {
                                  await onCellEdit!(row.original, column.id, value);
                                  setEditing(null);
                                }}
                              />
                            ) : (
                              flexRender(column.columnDef.cell, cell.getContext())
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <DataTablePagination meta={meta} page={state.page} pageSize={state.pageSize} onPageChange={state.setPage} onPageSizeChange={state.setPageSize} />
    </div>
  );
}
