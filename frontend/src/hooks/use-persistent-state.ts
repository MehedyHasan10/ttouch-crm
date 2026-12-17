import * as React from 'react';

/**
 * useState backed by localStorage (per browser). Used for table preferences such
 * as column visibility, widths, order and pinning. Falls back to memory when
 * storage is unavailable.
 */
export function usePersistentState<T>(key: string, initial: T): [T, React.Dispatch<React.SetStateAction<T>>] {
  const [value, setValue] = React.useState<T>(() => {
    if (typeof window === 'undefined') return initial;
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) return initial;
      const stored = JSON.parse(raw) as T;
      const isPlainObject = (v: unknown) => typeof v === 'object' && v !== null && !Array.isArray(v);
      // Merge objects so newly added keys keep their defaults.
      return isPlainObject(initial) && isPlainObject(stored) ? ({ ...initial, ...stored } as T) : stored;
    } catch {
      return initial;
    }
  });

  React.useEffect(() => {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* storage full or disabled */
    }
  }, [key, value]);

  return [value, setValue];
}

export function clearPersistentState(key: string) {
  try {
    window.localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}
