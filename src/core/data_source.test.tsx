// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { GetRowsParams, GetRowsResult, GridDataSource, GridQuery } from '../types';
import { useDataSourceRows } from './data_source';

interface Item {
  id: number;
  rev: number;
}

const EMPTY_QUERY: GridQuery = { filters: [], sorting: [] };

/** A dataSource whose getRows can be resolved / rejected by hand */
const createSource = (total: number, options: { blockSize?: number; maxBlocks?: number } = {}) => {
  const calls: GetRowsParams[] = [];
  const pending = new Map<GetRowsParams, { resolve: (res: GetRowsResult<Item>) => void; reject: (e: unknown) => void }>();
  let rev = 0;
  const source: GridDataSource<Item> = {
    ...options,
    getRows: params =>
      new Promise((resolve, reject) => {
        calls.push(params);
        pending.set(params, { resolve, reject });
      }),
  };
  const open = (startRow: number) => [...pending.keys()].filter(p => p.startRow === startRow);
  return {
    source,
    calls,
    /** startRow of the requests not yet answered */
    waiting: () => [...pending.keys()].map(p => p.startRow),
    setRev: (n: number) => {
      rev = n;
    },
    respond: async (startRow: number, totalCount = total) => {
      await act(async () => {
        for (const params of open(startRow)) {
          const rows = Array.from({ length: Math.max(0, Math.min(params.endRow, totalCount) - params.startRow) }, (_, i) => ({ id: params.startRow + i, rev }));
          pending.get(params)!.resolve({ rows, totalCount });
          pending.delete(params);
        }
      });
    },
    fail: async (startRow: number) => {
      await act(async () => {
        for (const params of open(startRow)) {
          pending.get(params)!.reject(new Error('failed'));
          pending.delete(params);
        }
      });
    },
  };
};

const setup = (s: ReturnType<typeof createSource>, query: GridQuery = EMPTY_QUERY, onError?: (error: unknown, params: GetRowsParams) => void) =>
  renderHook(({ source, query }: { source: GridDataSource<Item> | undefined; query: GridQuery }) => useDataSourceRows(source, query, onError), {
    initialProps: { source: s.source as GridDataSource<Item> | undefined, query },
  });

describe('useDataSourceRows', () => {
  it('does nothing without a dataSource', () => {
    const { result } = renderHook(() => useDataSourceRows<Item>(undefined, EMPTY_QUERY));
    expect(result.current.rows).toEqual([]);
    expect(result.current.loading).toBe(false);
    expect(result.current.totalCount).toBeUndefined();
  });

  it('loads the first block initially', async () => {
    const s = createSource(1000);
    const { result } = setup(s);
    expect(s.calls).toHaveLength(1);
    expect(s.calls[0]).toMatchObject({ startRow: 0, endRow: 100, filters: [], sorting: [] });
    expect(result.current.loading).toBe(true);
    expect(result.current.totalCount).toBeUndefined();

    await s.respond(0);
    expect(result.current.loading).toBe(false);
    expect(result.current.totalCount).toBe(1000);
    expect(result.current.rows).toHaveLength(100);
    expect(result.current.indexOf(42)).toBe(42);
    expect(result.current.indexOf(100)).toBe(-1);
  });

  it('loads the blocks in the visible range and joins them in block order', async () => {
    const s = createSource(1000);
    const { result } = setup(s);
    await s.respond(0);

    act(() => result.current.setRange(250, 320));
    expect(s.waiting()).toEqual([200, 300]);
    // Even if a later block arrives first, the order follows the block index
    await s.respond(300);
    await s.respond(200);
    expect(result.current.rows.map(r => r.id).filter(id => id % 100 === 0)).toEqual([0, 200, 300]);
    // Virtual row index <-> position in rows
    expect(result.current.indexOf(250)).toBe(150);
    expect(result.current.indexOf(150)).toBe(-1);
    expect(result.current.virtualIndexOf(150)).toBe(250);
    expect(result.current.virtualIndexOf(99)).toBe(99);
    expect(result.current.virtualIndexOf(300)).toBe(-1);
  });

  it('does not reload when the same range is reported again', async () => {
    const s = createSource(1000);
    const { result } = setup(s);
    await s.respond(0);
    act(() => result.current.setRange(0, 40));
    act(() => result.current.setRange(0, 40));
    expect(s.calls).toHaveLength(1);
  });

  it('aborts loading blocks scrolled past (keeps one block on each side)', async () => {
    const s = createSource(100000);
    const { result } = setup(s);
    await s.respond(0);

    act(() => result.current.setRange(500, 540));
    act(() => result.current.setRange(600, 640));
    act(() => result.current.setRange(5000, 5040));
    const signalOf = (startRow: number) => s.calls.find(c => c.startRow === startRow)!.signal;
    expect(signalOf(500).aborted).toBe(true);
    expect(signalOf(600).aborted).toBe(true);
    expect(signalOf(5000).aborted).toBe(false);

    // Responses to aborted requests are dropped
    await s.respond(500);
    expect(result.current.indexOf(500)).toBe(-1);
    await s.respond(5000);
    expect(result.current.indexOf(5000)).toBe(100);

    // Loading of the adjacent block is kept
    act(() => result.current.setRange(5100, 5140));
    act(() => result.current.setRange(5200, 5240));
    expect(signalOf(5100).aborted).toBe(false);
  });

  it('does not load blocks beyond the number of matching rows', async () => {
    const s = createSource(150);
    const { result } = setup(s);
    await s.respond(0);
    act(() => result.current.setRange(100, 260));
    expect(s.waiting()).toEqual([100]);
    await s.respond(100);
    expect(result.current.rows).toHaveLength(150);
    expect(result.current.indexOf(149)).toBe(149);
    expect(result.current.indexOf(150)).toBe(-1);
  });

  it('drops the least recently viewed blocks beyond maxBlocks (keeps visible blocks)', async () => {
    const s = createSource(1000, { blockSize: 10, maxBlocks: 2 });
    const { result } = setup(s);
    await s.respond(0);
    for (const start of [10, 20, 30]) {
      act(() => result.current.setRange(start, start + 5));
      await s.respond(start);
    }
    expect(result.current.rows.map(r => r.id).filter(id => id % 10 === 0)).toEqual([20, 30]);
    expect(result.current.indexOf(0)).toBe(-1);

    // Scrolling back reloads it
    act(() => result.current.setRange(0, 5));
    expect(s.waiting()).toEqual([0]);
  });

  it('drops the cache and loads from the top when the query changes (row count keeps the previous value until the next response)', async () => {
    const s = createSource(1000);
    const { result, rerender } = setup(s);
    await s.respond(0);
    act(() => result.current.setRange(300, 340));

    const query: GridQuery = { filters: [{ id: 'name', value: 'a' }], sorting: [{ id: 'name', desc: true }] };
    rerender({ source: s.source, query });
    // Blocks being loaded are aborted; the first block is loaded with the new query
    expect(s.calls.find(c => c.startRow === 300)!.signal.aborted).toBe(true);
    const last = s.calls[s.calls.length - 1];
    expect(last).toMatchObject({ startRow: 0, endRow: 100, filters: query.filters, sorting: query.sorting });
    expect(result.current.rows).toEqual([]);
    expect(result.current.totalCount).toBe(1000);

    await s.respond(0, 30);
    expect(result.current.totalCount).toBe(30);
    expect(result.current.rows).toHaveLength(30);
  });

  it('does not reload for an equal query (a recreated object)', async () => {
    const s = createSource(1000);
    const { rerender } = setup(s);
    await s.respond(0);
    rerender({ source: s.source, query: { filters: [], sorting: [] } });
    expect(s.calls).toHaveLength(1);
  });

  it('refresh: visible blocks keep the previous rows until the response arrives, hidden blocks are dropped', async () => {
    const s = createSource(1000);
    const { result } = setup(s);
    await s.respond(0);
    act(() => result.current.setRange(100, 140));
    await s.respond(100);

    s.setRev(1);
    let done = false;
    act(
      () =>
        void result.current.refresh().then(() => {
          done = true;
        }),
    );
    // Block 1 is visible. Block 0 is dropped, block 1 keeps the previous rows
    expect(s.waiting()).toEqual([100]);
    expect(result.current.indexOf(0)).toBe(-1);
    expect(result.current.rows[result.current.indexOf(100)]).toEqual({ id: 100, rev: 0 });
    expect(done).toBe(false);

    await s.respond(100);
    expect(done).toBe(true);
    expect(result.current.rows[result.current.indexOf(100)]).toEqual({ id: 100, rev: 1 });
  });

  it('reloads at the current position when the dataSource is recreated (same as refresh)', async () => {
    const s = createSource(1000);
    const { result, rerender } = setup(s);
    await s.respond(0);

    const next = createSource(1000);
    next.setRev(2);
    rerender({ source: next.source, query: EMPTY_QUERY });
    expect(next.waiting()).toEqual([0]);
    expect(result.current.rows[0]).toEqual({ id: 0, rev: 0 });
    await next.respond(0);
    expect(result.current.rows[0]).toEqual({ id: 0, rev: 2 });
  });

  it('reloads the first block even with 0 rows (refresh, recreated dataSource, query change)', async () => {
    const s = createSource(0);
    const { result, rerender } = setup(s);
    await s.respond(0);
    expect(result.current.totalCount).toBe(0);
    expect(result.current.rows).toEqual([]);

    // refresh: shows rows if any were added
    act(() => void result.current.refresh());
    expect(s.waiting()).toEqual([0]);
    await s.respond(0, 1);
    expect(result.current.totalCount).toBe(1);
    expect(result.current.rows).toEqual([{ id: 0, rev: 0 }]);

    // Recreated dataSource (after going back to 0 rows)
    act(() => void result.current.refresh());
    await s.respond(0, 0);
    expect(result.current.rows).toEqual([]);
    const next = createSource(0);
    rerender({ source: next.source, query: EMPTY_QUERY });
    expect(next.waiting()).toEqual([0]);
    await next.respond(0, 2);
    expect(result.current.rows).toHaveLength(2);

    // Query change (loads from the top even if the previous row count is 0)
    act(() => void result.current.refresh());
    await next.respond(0, 0);
    rerender({ source: next.source, query: { filters: [{ id: 'name', value: 'a' }], sorting: [] } });
    expect(next.waiting()).toEqual([0]);
    await next.respond(0, 3);
    expect(result.current.rows).toHaveLength(3);
  });

  it('does not cache a failed block and reloads it when it becomes visible again', async () => {
    const s = createSource(1000);
    const { result } = setup(s);
    await s.respond(0);

    act(() => result.current.setRange(100, 140));
    expect(result.current.isFailed(100)).toBe(false);
    await s.fail(100);
    expect(result.current.loading).toBe(false);
    expect(result.current.indexOf(100)).toBe(-1);
    expect(result.current.isFailed(100)).toBe(true);
    expect(result.current.isFailed(199)).toBe(true);
    expect(result.current.isFailed(99)).toBe(false);
    // While visible, it is not reloaded even if the range moves (stays as failed rows)
    act(() => result.current.setRange(110, 150));
    expect(s.waiting()).toEqual([]);

    act(() => result.current.setRange(0, 40));
    act(() => result.current.setRange(100, 140));
    expect(s.waiting()).toEqual([100]);
    expect(result.current.isFailed(100)).toBe(false);
    await s.respond(100);
    expect(result.current.indexOf(100)).toBe(100);
  });

  it('reports failures to onError (not aborts)', async () => {
    const s = createSource(100000);
    const onError = vi.fn();
    const { result } = setup(s, EMPTY_QUERY, onError);
    await s.fail(0);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0][0]).toBeInstanceOf(Error);
    expect(onError.mock.calls[0][1]).toMatchObject({ startRow: 0, endRow: 100, filters: [], sorting: [] });
    // Failed rows can be shown even if the first block fails
    expect(result.current.totalCount).toBeUndefined();
    expect(result.current.isFailed(0)).toBe(true);

    // A request aborted after scrolling past is not reported even if it fails later
    act(() => result.current.setRange(500, 540));
    act(() => result.current.setRange(5000, 5040));
    await s.fail(500);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(result.current.isFailed(500)).toBe(false);
  });

  it('retry: reloads failed blocks', async () => {
    const s = createSource(1000);
    const { result } = setup(s);
    await s.fail(0);
    expect(s.waiting()).toEqual([]);

    let done = false;
    act(
      () =>
        void result.current.retry().then(() => {
          done = true;
        }),
    );
    // Back to skeleton rows while reloading
    expect(result.current.isFailed(0)).toBe(false);
    expect(result.current.loading).toBe(true);
    expect(s.waiting()).toEqual([0]);
    await s.respond(0);
    expect(done).toBe(true);
    expect(result.current.rows).toHaveLength(100);

    // Does nothing when nothing has failed
    await act(() => result.current.retry());
    expect(s.calls).toHaveLength(2);
  });

  it('refresh: also reloads failed blocks; a failed reload keeps the previous rows (still reported to onError)', async () => {
    const s = createSource(1000);
    const onError = vi.fn();
    const { result } = setup(s, EMPTY_QUERY, onError);
    await s.fail(0);
    act(() => void result.current.refresh());
    expect(result.current.isFailed(0)).toBe(false);
    await s.respond(0);
    expect(result.current.rows).toHaveLength(100);

    act(() => void result.current.refresh());
    await s.fail(0);
    expect(onError).toHaveBeenCalledTimes(2);
    expect(result.current.isFailed(0)).toBe(false);
    expect(result.current.rows[0]).toEqual({ id: 0, rev: 0 });
  });

  it('treats getRows throwing instead of returning a Promise as a failure', async () => {
    const onError = vi.fn();
    const source: GridDataSource<Item> = {
      getRows: () => {
        throw new Error('sync');
      },
    };
    const { result } = renderHook(() => useDataSourceRows(source, EMPTY_QUERY, onError));
    await act(async () => {});
    expect(onError).toHaveBeenCalledTimes(1);
    expect(result.current.isFailed(0)).toBe(true);
    expect(result.current.loading).toBe(false);
  });

  it('aborts loading on unmount', () => {
    const s = createSource(1000);
    const { unmount } = setup(s);
    unmount();
    expect(s.calls[0].signal.aborted).toBe(true);
  });
});
