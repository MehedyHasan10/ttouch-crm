'use client';

import * as React from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { CellEditor } from './types';

interface EditableCellProps<TData> {
  row: TData;
  editor: CellEditor<TData>;
  initialValue: string;
  onSave: (value: string) => Promise<void>;
  onCancel: () => void;
}

/** In-place editor used by the data table. Enter/blur saves, Escape cancels. */
export function EditableCell<TData>({ row, editor, initialValue, onSave, onCancel }: EditableCellProps<TData>) {
  const [value, setValue] = React.useState(initialValue);
  const [error, setError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const done = React.useRef(false);

  const commit = async () => {
    if (done.current || saving) return;
    if (value === initialValue) {
      done.current = true;
      onCancel();
      return;
    }
    const message = editor.validate?.(value, row) ?? null;
    if (message) {
      setError(message);
      return;
    }
    setSaving(true);
    try {
      await onSave(value);
      done.current = true;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save');
      setSaving(false);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      done.current = true;
      onCancel();
    } else if (e.key === 'Enter' && (editor.type !== 'textarea' || e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      void commit();
    }
  };

  const base = cn(
    'bg-background h-full w-full rounded-sm border px-1.5 text-sm outline-none',
    error ? 'border-destructive ring-destructive/25 ring-2' : 'border-primary ring-primary/25 ring-2',
  );
  const common = {
    autoFocus: true,
    disabled: saving,
    onKeyDown,
    onBlur: () => void commit(),
    'aria-invalid': !!error,
    title: error ?? undefined,
  };

  let control: React.ReactNode;
  if (editor.type === 'select') {
    control = (
      <select {...common} value={value} onChange={(e) => setValue(e.target.value)} className={cn(base, 'py-0')}>
        {(editor.options ?? []).map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    );
  } else if (editor.type === 'textarea') {
    control = (
      <textarea
        {...common}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        rows={3}
        className={cn(base, 'absolute top-0 left-0 z-20 min-h-20 w-[max(100%,18rem)] py-1 shadow-lg')}
        placeholder={editor.placeholder ?? 'Ctrl+Enter to save'}
      />
    );
  } else {
    control = (
      <input
        {...common}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        type={editor.type === 'date' ? 'date' : 'text'}
        inputMode={editor.type === 'number' || editor.type === 'money' ? 'decimal' : editor.type === 'phone' ? 'tel' : undefined}
        placeholder={editor.placeholder}
        className={cn(base, (editor.type === 'number' || editor.type === 'money') && 'text-right tabular')}
        onFocus={(e) => e.currentTarget.select()}
      />
    );
  }

  return (
    <div className="relative -mx-1 h-7">
      {control}
      {saving && <Loader2 className="text-muted-foreground absolute top-1/2 right-1.5 size-3.5 -translate-y-1/2 animate-spin" />}
      {error && (
        <div className="bg-destructive text-destructive-foreground absolute top-full left-0 z-30 mt-1 max-w-64 rounded px-2 py-1 text-xs whitespace-normal shadow">{error}</div>
      )}
    </div>
  );
}
