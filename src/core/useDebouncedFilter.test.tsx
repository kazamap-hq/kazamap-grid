// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import type { Column } from '@tanstack/react-table';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_DEBOUNCE_MS, useDebouncedFilter } from './useDebouncedFilter';

/** A column that only holds one filter value */
const createColumn = (initial?: unknown) => {
  let value = initial;
  const setFilterValue = vi.fn((next: unknown) => {
    value = next;
  });
  const column = { getFilterValue: () => value, setFilterValue } as unknown as Column<unknown, unknown>;
  return {
    column,
    setFilterValue,
    setExternally: (next: unknown) => {
      value = next;
    },
  };
};

const toDraft = (v: unknown) => (typeof v === 'string' ? v : '');
const toFilter = (draft: string) => draft || undefined;

describe('useDebouncedFilter', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps the input locally and applies it once after debounceMs', () => {
    const c = createColumn();
    const { result } = renderHook(() => useDebouncedFilter(c.column, toDraft, toFilter));
    act(() => result.current.setDraft('公'));
    act(() => result.current.setDraft('公園'));
    expect(result.current.draft).toBe('公園');
    expect(c.setFilterValue).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(DEFAULT_DEBOUNCE_MS - 1);
    });
    expect(c.setFilterValue).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(c.setFilterValue).toHaveBeenCalledTimes(1);
    expect(c.setFilterValue).toHaveBeenCalledWith('公園');
  });

  it('immediate, flush and debounceMs: 0 apply without waiting', () => {
    const c = createColumn();
    const { result } = renderHook(() => useDebouncedFilter(c.column, toDraft, toFilter));
    act(() => result.current.setDraft('a', { immediate: true }));
    expect(c.setFilterValue).toHaveBeenLastCalledWith('a');
    act(() => result.current.setDraft('ab'));
    act(() => result.current.flush());
    expect(c.setFilterValue).toHaveBeenLastCalledWith('ab');
    act(() => {
      vi.runAllTimers();
    });
    expect(c.setFilterValue).toHaveBeenCalledTimes(2);

    const c0 = createColumn();
    const { result: r0 } = renderHook(() => useDebouncedFilter(c0.column, toDraft, toFilter, 0));
    act(() => r0.current.setDraft('x'));
    expect(c0.setFilterValue).toHaveBeenCalledWith('x');
  });

  it('applies nothing when the input goes back to the applied value', () => {
    const c = createColumn('公園');
    const { result } = renderHook(() => useDebouncedFilter(c.column, toDraft, toFilter));
    expect(result.current.draft).toBe('公園');
    act(() => result.current.setDraft('公園の'));
    act(() => result.current.setDraft('公園'));
    act(() => {
      vi.runAllTimers();
    });
    expect(c.setFilterValue).not.toHaveBeenCalled();
  });

  it('clears the filter (undefined) when emptied', () => {
    const c = createColumn('公園');
    const { result } = renderHook(() => useDebouncedFilter(c.column, toDraft, toFilter));
    act(() => result.current.setDraft(''));
    act(() => {
      vi.runAllTimers();
    });
    expect(c.setFilterValue).toHaveBeenCalledWith(undefined);
  });

  it('syncs the draft and drops the pending update when the filter changes from outside', () => {
    const c = createColumn('公園');
    const { result, rerender } = renderHook(() => useDebouncedFilter(c.column, toDraft, toFilter));
    act(() => result.current.setDraft('公園の'));
    // Clear the filter (the grid re-renders)
    c.setExternally(undefined);
    rerender();
    expect(result.current.draft).toBe('');
    act(() => {
      vi.runAllTimers();
    });
    expect(c.setFilterValue).not.toHaveBeenCalled();
  });

  it('applies a pending update immediately on unmount', () => {
    const c = createColumn();
    const { result, unmount } = renderHook(() => useDebouncedFilter(c.column, toDraft, toFilter));
    act(() => result.current.setDraft('公園'));
    unmount();
    expect(c.setFilterValue).toHaveBeenCalledWith('公園');
  });
});
