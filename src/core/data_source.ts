import { useEffect, useMemo, useRef, useState } from 'react';
import type { GetRowsParams, GetRowsResult, GridDataSource, GridQuery } from '../types';

export const DEFAULT_BLOCK_SIZE = 100;
export const DEFAULT_MAX_BLOCKS = 50;

const EMPTY: never[] = [];

interface BlockStore<TData> {
  /** Block index → rows. Map order is the viewing order (least recently viewed first) */
  blocks: Map<number, TData[]>;
  inflight: Map<number, AbortController>;
  /** Blocks marked for reload by refresh (their old rows are shown until the new ones arrive) */
  stale: Set<number>;
  /** Blocks that failed to load (and have no rows). Not reloaded while visible; failed rows are shown */
  failed: Set<number>;
  totalCount?: number;
  /** Visible row range (virtual row indexes, inclusive) */
  range: [number, number];
  /** Incremented whenever blocks change (to rebuild the concatenated array) */
  version: number;
}

export interface DataSourceRows<TData> {
  /** Loaded blocks concatenated in block order (used as TanStack's data) */
  rows: TData[];
  /** Number of rows matching the query (undefined until the first response) */
  totalCount?: number;
  loading: boolean;
  /** Virtual row index → position in rows (-1 if not loaded) */
  indexOf: (virtualIndex: number) => number;
  /** Position in rows → virtual row index (the inverse of indexOf) */
  virtualIndexOf: (index: number) => number;
  /** Reports the visible range. Loads missing blocks and aborts loads outside the range */
  setRange: (start: number, end: number) => void;
  /** Whether the row's block failed to load (an unloaded row shown as failed instead of a skeleton) */
  isFailed: (virtualIndex: number) => boolean;
  /** Whether the row's block is loaded but too short to contain it (totalCount disagrees with the actual rows; avoids a skeleton that never resolves) */
  isMissing: (virtualIndex: number) => boolean;
  /** Reloads failed blocks (resolves when the visible blocks are settled) */
  retry: () => Promise<void>;
  /** Reloads at the current position (resolves when the visible blocks arrive) */
  refresh: () => Promise<void>;
}

/**
 * Loads and holds the blocks of a dataSource. When the query (compared as JSON) changes, the cache is dropped and
 * loading starts from the top; when the dataSource is recreated or refresh() is called, it reloads at the current
 * position.
 * Failed blocks are reported with onError (aborts are not) and stay failed while visible (they reload on retry(),
 * refresh(), or when they leave the range and become visible again).
 * Does nothing without a dataSource
 */
export function useDataSourceRows<TData>(
  dataSource: GridDataSource<TData> | undefined,
  query: GridQuery,
  onError?: (error: unknown, params: GetRowsParams) => void,
): DataSourceRows<TData> {
  const blockSize = dataSource?.blockSize ?? DEFAULT_BLOCK_SIZE;
  const maxBlocks = Math.max(1, dataSource?.maxBlocks ?? DEFAULT_MAX_BLOCKS);
  const store = useRef<BlockStore<TData>>({ blocks: new Map(), inflight: new Map(), stale: new Set(), failed: new Set(), range: [0, 0], version: 0 });
  const [, rerender] = useState(0);
  const bump = () => rerender(n => n + 1);

  const queryKey = JSON.stringify(query);
  const latest = useRef({ dataSource, query, blockSize, maxBlocks, onError });
  latest.current = { dataSource, query, blockSize, maxBlocks, onError };

  const blockRangeOf = ([start, end]: [number, number], size: number) => [Math.floor(start / size), Math.floor(end / size)] as const;

  /** Loads missing (and stale) blocks in the visible range. Resolves when all started blocks are settled */
  const load = (): Promise<void> => {
    const st = store.current;
    const { dataSource: source, query: q, blockSize: size, maxBlocks: max } = latest.current;
    if (!source) return Promise.resolve();
    const [first, last] = blockRangeOf(st.range, size);
    const inflightBefore = st.inflight.size;
    // Do not wait for blocks scrolled past quickly (keep one block on each side)
    for (const [b, controller] of st.inflight) {
      if (b < first - 1 || b > last + 1) {
        controller.abort();
        st.inflight.delete(b);
      }
    }
    // Forget failures outside the range (they reload when visible again)
    for (const b of st.failed) {
      if (b < first || b > last) st.failed.delete(b);
    }
    const requests: Promise<void>[] = [];
    for (let b = first; b <= last; b++) {
      const cached = st.blocks.get(b);
      if (cached) {
        // Move viewed blocks to the end (so they are evicted later)
        st.blocks.delete(b);
        st.blocks.set(b, cached);
        if (!st.stale.has(b)) continue;
      }
      // Skip blocks beyond the row count, but always load the first block even with 0 rows (otherwise new rows would go unnoticed)
      if (st.inflight.has(b) || st.failed.has(b) || (b > 0 && st.totalCount !== undefined && b * size >= st.totalCount)) continue;
      const controller = new AbortController();
      st.inflight.set(b, controller);
      const params: GetRowsParams = { startRow: b * size, endRow: (b + 1) * size, filters: q.filters, sorting: q.sorting, signal: controller.signal };
      requests.push(
        // A throw before getRows returns a Promise also counts as a failure
        new Promise<GetRowsResult<TData>>(resolve => resolve(source.getRows(params))).then(
          res => {
            if (controller.signal.aborted) return;
            st.inflight.delete(b);
            st.stale.delete(b);
            st.blocks.set(b, res.rows);
            st.totalCount = res.totalCount;
            evict(max);
            st.version++;
            bump();
          },
          error => {
            // Failed blocks are not cached. On a reload the old rows stay (reloaded on the next range change);
            // without rows, failed rows are shown
            if (controller.signal.aborted) return;
            st.inflight.delete(b);
            if (!st.blocks.has(b)) st.failed.add(b);
            bump();
            latest.current.onError?.(error, params);
          },
        ),
      );
    }
    // To update the loading indicator (no re-render if the count did not change)
    if (st.inflight.size !== inflightBefore) bump();
    return Promise.all(requests).then(() => {});
  };

  // Evict the least recently viewed blocks first (blocks in the visible range are kept)
  const evict = (max: number) => {
    const st = store.current;
    const [first, last] = blockRangeOf(st.range, latest.current.blockSize);
    for (const b of st.blocks.keys()) {
      if (st.blocks.size <= max) break;
      if (b < first || b > last) {
        st.blocks.delete(b);
        st.stale.delete(b);
      }
    }
  };

  const abortAll = () => {
    const st = store.current;
    for (const controller of st.inflight.values()) controller.abort();
    st.inflight.clear();
  };

  /** When the query changes: drop the cache and start from the top (the row count keeps its old value until the next response; the grid scrolls back to the top) */
  const reset = () => {
    const st = store.current;
    abortAll();
    st.blocks = new Map();
    st.stale.clear();
    st.failed.clear();
    st.version++;
    const [start, end] = st.range;
    st.range = [0, end - start];
    bump();
    return load();
  };

  /** Reload at the current position: visible blocks stay shown until the new rows arrive, others are dropped */
  const refresh = () => {
    const st = store.current;
    abortAll();
    st.failed.clear();
    const [first, last] = blockRangeOf(st.range, latest.current.blockSize);
    for (const b of st.blocks.keys()) {
      if (b < first || b > last) st.blocks.delete(b);
      else st.stale.add(b);
    }
    st.version++;
    bump();
    return load();
  };

  // Reset when the query (or blockSize) changes; refresh when only the dataSource was recreated
  const previous = useRef<{ source: GridDataSource<TData>; key: string } | undefined>(undefined);
  useEffect(() => {
    if (!dataSource) return;
    const key = `${queryKey}:${blockSize}`;
    const prev = previous.current;
    previous.current = { source: dataSource, key };
    if (prev && prev.key === key && prev.source !== dataSource) refresh();
    else reset();
  }, [dataSource, queryKey, blockSize]); // eslint-disable-line react-hooks/exhaustive-deps -- query is compared via queryKey

  useEffect(() => abortAll, []); // eslint-disable-line react-hooks/exhaustive-deps

  const st = store.current;
  const { rows, offsets } = useMemo(() => {
    if (!dataSource) return { rows: EMPTY as TData[], offsets: new Map<number, number>() };
    const keys = [...st.blocks.keys()].sort((a, b) => a - b);
    const offsets = new Map<number, number>();
    const rows: TData[] = [];
    for (const b of keys) {
      offsets.set(b, rows.length);
      rows.push(...st.blocks.get(b)!);
    }
    return { rows, offsets };
  }, [dataSource, st.version]); // eslint-disable-line react-hooks/exhaustive-deps -- blocks are tracked via version

  return {
    rows,
    totalCount: dataSource ? st.totalCount : undefined,
    loading: Boolean(dataSource) && st.inflight.size > 0,
    indexOf: i => {
      const b = Math.floor(i / blockSize);
      const offset = offsets.get(b);
      if (offset === undefined) return -1;
      const within = i - b * blockSize;
      return within < st.blocks.get(b)!.length ? offset + within : -1;
    },
    virtualIndexOf: index => {
      for (const [b, offset] of offsets) {
        if (index >= offset && index < offset + st.blocks.get(b)!.length) return b * blockSize + index - offset;
      }
      return -1;
    },
    setRange: (start, end) => {
      if (!latest.current.dataSource) return;
      const [s, e] = store.current.range;
      if (s === start && e === end) return;
      store.current.range = [start, end];
      void load();
    },
    isFailed: i => st.failed.has(Math.floor(i / blockSize)),
    isMissing: i => {
      const b = Math.floor(i / blockSize);
      const block = st.blocks.get(b);
      return block !== undefined && i - b * blockSize >= block.length;
    },
    retry: () => {
      const st = store.current;
      if (!st.failed.size) return Promise.resolve();
      st.failed.clear();
      bump();
      return load();
    },
    refresh: () => (latest.current.dataSource ? refresh() : Promise.resolve()),
  };
}
