import type { RowData } from '@tanstack/react-table';

export type EditorType = 'text' | 'textarea' | 'number' | 'money' | 'date' | 'select' | 'phone';

export interface CellEditor<TData> {
  type: EditorType;
  options?: { label: string; value: string }[];
  /** Raw value placed in the editor (defaults to row[columnId] as string). */
  getValue?: (row: TData) => string;
  /** Returns an error message, or null when valid. */
  validate?: (value: string, row: TData) => string | null;
  /** Hide the editor for some rows. */
  isEditable?: (row: TData) => boolean;
  placeholder?: string;
}

declare module '@tanstack/react-table' {
  interface ColumnMeta<TData extends RowData, TValue> {
    /** Human label used in column settings and exports. */
    label?: string;
    align?: 'left' | 'right' | 'center';
    editor?: CellEditor<TData>;
    cellClassName?: string;
  }
}

export interface TablePrefs {
  columnVisibility: Record<string, boolean>;
  columnSizing: Record<string, number>;
  columnOrder: string[];
  columnPinning: { left?: string[]; right?: string[] };
}
