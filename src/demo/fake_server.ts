import type { ColumnFiltersState, SortingState } from '@tanstack/react-table';
import { BLANK_OPTION, type ContainsFilterValue, type ExcludeFilterValue } from '../core/distinct';
import { numberMatches, type NumberFilterValue } from '../core/number_filter';
import { dateRangeEnd, dateRangeStart, dateTimeKeyOf, type DateFilterValue } from '../core/date';
import type { DistinctValue, GridQuery, KazamapColumnDef, LoadDistinctValuesParams } from '../types';

// Mock of a server that filters and sorts (with a delay). Also an example of how to read the grid's filter values
// Rows come from rowAt(i) and values from valueOf(i, columnId) (so one million rows need not be held as objects)

export interface FakeTable<T> {
  count: number;
  rowAt: (i: number) => T;
  valueOf: (i: number, columnId: string) => unknown;
  /** Row id → row index (-1 if not found). Used by getRowIndex */
  indexOfId?: (rowId: string) => number;
}

interface ColumnInfo {
  dataType?: string;
  match?: 'any' | 'all';
}

const isBlank = (v: unknown) => v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0);
const isContains = (f: unknown): f is ContainsFilterValue => typeof f === 'object' && f !== null && !Array.isArray(f) && 'contains' in f;
const isExclude = (f: unknown): f is ExcludeFilterValue => typeof f === 'object' && f !== null && !Array.isArray(f) && Array.isArray((f as ExcludeFilterValue).exclude);

/** Filter for one column (like one term of an SQL WHERE clause) */
const matches = (v: unknown, f: unknown, col: ColumnInfo): boolean => {
  switch (col.dataType) {
    case 'number': {
      return numberMatches(isBlank(v) ? undefined : Number(v), f as NumberFilterValue);
    }
    case 'date': {
      const df = f as DateFilterValue;
      if (df.blank) return isBlank(v);
      // Compared in the runtime's time zone (from / to are dates, or down to the minute for withTime columns)
      const key = isBlank(v) ? undefined : dateTimeKeyOf(v);
      return key !== undefined && (!df.from || key >= dateRangeStart(df.from)) && (!df.to || key <= dateRangeEnd(df.to));
    }
    case 'boolean':
      return f === BLANK_OPTION ? isBlank(v) : v === f;
    case 'geometry':
      return f === BLANK_OPTION ? isBlank(v) : (v as { type?: string } | null)?.type === f;
  }
  // distinct (array of selected values; null is blank), contains ({ contains }), or values unchecked from "all" ({ exclude }; everything else)
  if (isContains(f)) return !isBlank(v) && String(v).toLowerCase().includes(f.contains.toLowerCase());
  if (isExclude(f)) return !f.exclude.includes(isBlank(v) ? null : v);
  if (Array.isArray(f)) {
    if (col.dataType === 'list') {
      const values: unknown[] = Array.isArray(v) && v.length ? v : [null];
      return col.match === 'all' ? f.every(x => values.includes(x)) : f.some(x => values.includes(x));
    }
    return f.includes(isBlank(v) ? null : v);
  }
  // Single selection for enum / badge, and contains for columns without a dataType
  if (f === BLANK_OPTION) return isBlank(v);
  if (col.dataType === 'enum' || col.dataType === 'badge') return v === f;
  return !isBlank(v) && String(v).toLowerCase().includes(String(f).toLowerCase());
};

const sortKeyOf = (v: unknown) => (Array.isArray(v) ? v.join(',') : v && typeof v === 'object' ? ((v as { type?: string }).type ?? '') : v);

/** Compares non-blank values. Strings are compared by code unit, not Intl.Collator, to stay fast at one million rows */
const compare = (a: unknown, b: unknown) => {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (typeof a === 'boolean' && typeof b === 'boolean') return Number(a) - Number(b);
  const sa = String(a);
  const sb = String(b);
  return sa < sb ? -1 : sa > sb ? 1 : 0;
};

const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(signal.reason);
      },
      { once: true },
    );
  });

export interface FakeServer<T> {
  /** Matching rows from startRow to endRow (endRow excluded) */
  getRows(params: GridQuery & { startRow: number; endRow: number; signal: AbortSignal }): Promise<{ rows: T[]; totalCount: number }>;
  loadDistinctValues(params: LoadDistinctValuesParams): Promise<DistinctValue[]>;
  /** Position of the row under the current query (-1 if it does not match or the table has no indexOfId) */
  getRowIndex(rowId: string, query: GridQuery & { signal: AbortSignal }): Promise<number>;
  /** Failure rate (0 to 1, default: 0). getRows, loadDistinctValues and getRowIndex fail at this rate after the delay (toggled in the demo) */
  failRate: number;
  /** Number of calls (shown in the demo) */
  stats: { requests: number };
}

/** Maximum number of distinct values returned (the grid lists up to 500) */
const MAX_DISTINCT = 1000;

export const createFakeServer = <T>(table: () => FakeTable<T>, columns: KazamapColumnDef<T>[], delayMs: () => number): FakeServer<T> => {
  const info = new Map<string, ColumnInfo>();
  for (const c of columns) {
    const id = c.id ?? (c as { accessorKey?: string }).accessorKey;
    if (id) info.set(id, { dataType: c.dataType, match: typeof c.floatingFilter === 'object' ? c.floatingFilter.match : undefined });
  }

  const filterIndexes = (t: FakeTable<T>, filters: ColumnFiltersState) => {
    const out: number[] = [];
    for (let i = 0; i < t.count; i++) {
      if (filters.every(f => matches(t.valueOf(i, f.id), f.value, info.get(f.id) ?? {}))) out.push(i);
    }
    return out;
  };

  // Later blocks with the same query reuse the filtered and sorted result
  let cache: { key: string; table: FakeTable<T>; indexes: number[] } | undefined;
  const query = (t: FakeTable<T>, filters: ColumnFiltersState, sorting: SortingState) => {
    const key = JSON.stringify({ filters, sorting });
    if (cache?.key === key && cache.table === t) return cache.indexes;
    const indexes = filterIndexes(t, filters);
    if (sorting.length) {
      // Build the sort keys per position up front (so valueOf is not called on every comparison)
      const keys = sorting.map(s => ({ values: indexes.map(i => sortKeyOf(t.valueOf(i, s.id))), desc: s.desc }));
      const order = indexes.map((_, p) => p);
      order.sort((a, b) => {
        for (const k of keys) {
          const x = k.values[a];
          const y = k.values[b];
          // Blanks go last, even when descending
          if (isBlank(x) || isBlank(y)) {
            if (isBlank(x) !== isBlank(y)) return isBlank(x) ? 1 : -1;
            continue;
          }
          const c = compare(x, y);
          if (c) return k.desc ? -c : c;
        }
        return a - b;
      });
      const sorted = order.map(p => indexes[p]);
      cache = { key, table: t, indexes: sorted };
      return sorted;
    }
    cache = { key, table: t, indexes };
    return indexes;
  };

  const stats = { requests: 0 };
  /** Waits, then fails at the failRate */
  const respond = async (signal: AbortSignal) => {
    await wait(delayMs(), signal);
    if (Math.random() < server.failRate) throw new Error('fake server: failed');
  };
  const server: FakeServer<T> = {
    stats,
    failRate: 0,
    async getRows({ startRow, endRow, filters, sorting, signal }) {
      stats.requests++;
      await respond(signal);
      const t = table();
      const indexes = query(t, filters, sorting);
      return { rows: indexes.slice(startRow, endRow).map(i => t.rowAt(i)), totalCount: indexes.length };
    },
    async getRowIndex(rowId, { filters, sorting, signal }) {
      await respond(signal);
      const t = table();
      const i = t.indexOfId?.(rowId) ?? -1;
      return i === -1 ? -1 : query(t, filters, sorting).indexOf(i);
    },
    async loadDistinctValues({ columnId, search, filters, signal }) {
      await respond(signal);
      const t = table();
      const isList = info.get(columnId)?.dataType === 'list';
      // Drop values not matching the search first (so columns with many unique values are not fully counted)
      const q = search.toLowerCase();
      const counts = new Map<unknown, number>();
      for (const i of filterIndexes(t, filters)) {
        const v = t.valueOf(i, columnId);
        const values = isList ? (Array.isArray(v) && v.length ? [...new Set(v)] : [null]) : [isBlank(v) ? null : v];
        for (const x of values) {
          if (q && (x === null || !String(x).toLowerCase().includes(q))) continue;
          if (counts.has(x)) counts.set(x, counts.get(x)! + 1);
          else if (counts.size < MAX_DISTINCT) counts.set(x, 1);
        }
      }
      return [...counts].map(([value, count]) => ({ value, count }));
    },
  };
  return server;
};
