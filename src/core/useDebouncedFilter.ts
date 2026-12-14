import { useEffect, useRef, useState } from 'react';
import type { Column } from '@tanstack/react-table';

export const DEFAULT_DEBOUNCE_MS = 250;

/**
 * Keeps a floating filter's input (draft) locally and calls column.setFilterValue after `debounceMs`.
 * When the filter changes from outside (cleared, reset remotely, etc.), the draft follows and a pending update is
 * dropped. A pending update is applied immediately on unmount (popover closed, column hidden)
 */
export function useDebouncedFilter<TData, TDraft>(
  column: Column<TData, unknown>,
  /** Filter value → draft */
  toDraft: (filterValue: unknown) => TDraft,
  /** Draft → filter value (undefined clears the filter) */
  toFilter: (draft: TDraft) => unknown,
  debounceMs = DEFAULT_DEBOUNCE_MS,
) {
  const filterValue = column.getFilterValue();
  const [draft, setDraftState] = useState(() => toDraft(filterValue));
  // The value last applied here (a different value means it changed from outside)
  const applied = useRef(filterValue);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pending = useRef<{ value: unknown } | null>(null);

  const latest = useRef({ column, toDraft });
  latest.current = { column, toDraft };

  const flush = () => {
    clearTimeout(timer.current);
    if (!pending.current) return;
    const { value } = pending.current;
    pending.current = null;
    applied.current = value;
    latest.current.column.setFilterValue(value);
  };

  useEffect(() => {
    if (Object.is(filterValue, applied.current)) return;
    applied.current = filterValue;
    clearTimeout(timer.current);
    pending.current = null;
    setDraftState(latest.current.toDraft(filterValue));
  }, [filterValue]);

  useEffect(() => flush, []); // eslint-disable-line react-hooks/exhaustive-deps -- on unmount only

  /** With `immediate`, applies without waiting (Enter, switching the operator, etc.) */
  const setDraft = (next: TDraft, { immediate = false } = {}) => {
    setDraftState(next);
    const value = toFilter(next);
    clearTimeout(timer.current);
    // Nothing to do if it equals the applied value (e.g. typed and then undone; filter values are JSON-serializable)
    if (JSON.stringify(value) === JSON.stringify(applied.current)) {
      pending.current = null;
      return;
    }
    pending.current = { value };
    if (immediate || debounceMs <= 0) flush();
    else timer.current = setTimeout(flush, debounceMs);
  };

  return { draft, setDraft, flush };
}
