import { useContext, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import type { Column, Table } from '@tanstack/react-table';
import type { DistinctValue, KazamapColumnDef } from '../types';
import { useDismiss } from '../core/useDismiss';
import { popoverPositionOf } from '../core/popover';
import { allowsFree, compareValues, filterConfigOf, isContains, isExclude, labelOf as labelWith } from '../core/distinct';
import { collatorOf, formatMessage, useGridLocale } from '../core/locales';
import { DistinctSourceContext } from '../core/distinct_source';
import { isComposingKey } from '../core/ime';
import { usePortalStyle } from '../core/portal_style';

/** Max number of items in the list (beyond that, users filter with search) */
const MAX_ITEMS = 500;
const POPOVER_MIN_WIDTH = 220;
const POPOVER_HEIGHT = 320;
const SEARCH_DEBOUNCE_MS = 250;

export interface DistinctFilterProps<TData> {
  column: Column<TData, unknown>;
  table: Table<TData>;
  /** Accessible name of the input and buttons */
  label?: string;
}

/**
 * Floating filter that picks from the values in the data. Nothing selected (undefined) means no filter.
 * String columns can also be filtered by substring of the typed text (disable with disableFree)
 */
export function DistinctFilter<TData>({ column, table, label }: DistinctFilterProps<TData>) {
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const filterValue = column.getFilterValue();
  const selected = Array.isArray(filterValue) ? filterValue : undefined;
  const excluded = isExclude(filterValue) ? filterValue.exclude : undefined;
  const { lang, messages: m } = useGridLocale();
  const labelOf = (v: unknown) => labelWith(v, m.filter.blank);

  const summary = isContains(filterValue)
    ? formatMessage(m.filter.contains, { text: filterValue.contains }, lang)
    : excluded
      ? formatMessage(m.filter.excludedCount, { n: excluded.length }, lang)
      : selected === undefined
        ? m.filter.all
        : selected.length === 0
          ? m.filter.none
          : selected.length === 1
            ? labelOf(selected[0])
            : formatMessage(m.filter.selectedCount, { n: selected.length }, lang);

  return (
    <>
      <button
        ref={anchor}
        type="button"
        className={`kz-grid-filter-input kz-grid-distinct-button${filterValue !== undefined ? ' kz-grid-distinct-active' : ''}`}
        title={selected ? selected.map(labelOf).join(', ') : excluded ? `${summary}: ${excluded.map(labelOf).join(', ')}` : isContains(filterValue) ? summary : undefined}
        // A name makes the inner text unread, so include the current filter
        aria-label={label && `${label} ${summary}`}
        aria-expanded={open}
        onClick={() => setOpen(o => !o)}
      >
        <span>{summary}</span>
        <span aria-hidden="true">▾</span>
      </button>
      {open && anchor.current && <DistinctPopover column={column} table={table} anchor={anchor.current} onClose={() => setOpen(false)} />}
    </>
  );
}

/** Fetches with loadDistinctValues (the column's, else the grid's) when given (per search text), otherwise the data's unique values and counts */
function useDistinctValues<TData>(column: Column<TData, unknown>, table: Table<TData>, search: string) {
  const config = filterConfigOf(column.columnDef as KazamapColumnDef<TData>);
  const source = useContext(DistinctSourceContext);
  const load = config.loadDistinctValues ?? source.load;
  const scope = config.distinctFilters ?? source.filters;
  const [loaded, setLoaded] = useState<{ values?: DistinctValue[]; loading: boolean; error?: unknown }>({ loading: Boolean(load) });
  // Retry after a failure (incrementing refetches)
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!load) return;
    const controller = new AbortController();
    setLoaded(l => ({ ...l, loading: true, error: undefined }));
    const timer = setTimeout(
      () => {
        load({
          columnId: column.id,
          search,
          filters: scope === 'none' ? [] : table.getState().columnFilters.filter(f => f.id !== column.id),
          signal: controller.signal,
        }).then(
          values => {
            if (!controller.signal.aborted) setLoaded({ values, loading: false });
          },
          error => {
            if (!controller.signal.aborted) setLoaded({ loading: false, error });
          },
        );
      },
      search ? SEARCH_DEBOUNCE_MS : 0,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [load, search, attempt]); // eslint-disable-line react-hooks/exhaustive-deps -- filters on other columns while open are not followed

  const facets = column.getFacetedUniqueValues();
  const entries = useMemo<[unknown, number | undefined][]>(
    () => (load ? (loaded.values ?? []).map(v => [v.value ?? null, v.count]) : [...facets.entries()]),
    [load, loaded.values, facets],
  );
  // With server-side filtering and no fetch, only the local rows' values are available (one page, or the loaded blocks)
  const partial = !load && Boolean(table.options.manualFiltering);
  return { entries, remote: Boolean(load), partial, loading: loaded.loading, error: loaded.error, retry: () => setAttempt(n => n + 1) };
}

function DistinctPopover<TData>({ column, table, anchor, onClose }: DistinctFilterProps<TData> & { anchor: HTMLElement; onClose: () => void }) {
  const portalStyle = usePortalStyle();
  const { lang, messages: m } = useGridLocale();
  const labelOf = (v: unknown) => labelWith(v, m.filter.blank);
  const root = useRef<HTMLDivElement>(null);
  const filterValue = column.getFilterValue();
  const contains = isContains(filterValue) ? filterValue.contains : undefined;
  const selected = Array.isArray(filterValue) ? filterValue : undefined;
  const excluded = isExclude(filterValue) ? filterValue.exclude : undefined;
  const free = allowsFree(column.columnDef as KazamapColumnDef<TData>);
  const [search, setSearch] = useState(contains ?? '');
  useDismiss(onClose, [root, anchor], anchor);

  const q = search.trim().toLowerCase();
  const { entries, remote, partial, loading, error, retry } = useDistinctValues(column, table, q);
  // Values selected or excluded but missing from the list are listed too, so they can be removed or restored (when not searching; count 0)
  const all = useMemo(() => {
    const values = new Map(entries);
    if (!q)
      (selected ?? excluded)?.forEach(v => {
        if (!values.has(v)) values.set(v, 0);
      });
    const collator = collatorOf(lang);
    return [...values.entries()].sort(([a], [b]) => compareValues(a, b, collator));
  }, [entries, selected, excluded, q, lang]);
  // When fetching, the fetcher also does the search
  const matched = q && !remote ? all.filter(([v]) => labelOf(v).toLowerCase().includes(q)) : all;
  const shown = matched.slice(0, MAX_ITEMS);
  // Whether the list has all the column's values. A fetched column does not when it holds only search results or may be cut at the limit
  const complete = !remote || (!q && entries.length < MAX_ITEMS);
  // Deselecting from "all" is stored as "all except these" (exclude). Only for fetched columns whose values are not all known (not list, where "contains any" does not fit)
  const canExclude = remote && (column.columnDef as KazamapColumnDef<TData>).dataType !== 'list';

  // While filtering by substring, nothing is checked (picking a value switches to filtering by just that value)
  const isChecked = (v: unknown) => contains === undefined && (excluded ? !excluded.includes(v) : selected === undefined || selected.includes(v));
  const setSelected = (next: unknown[]) => {
    // Selecting all removes the filter (only decidable when the list has all values)
    const everything = complete && all.every(([v]) => next.includes(v));
    column.setFilterValue(everything ? undefined : next);
  };
  const setExcluded = (next: unknown[]) => column.setFilterValue(next.length ? { exclude: next } : undefined);
  const toggle = (v: unknown) => {
    if (contains !== undefined) return setSelected([v]);
    if (excluded) return setExcluded(excluded.includes(v) ? excluded.filter(x => x !== v) : [...excluded, v]);
    if (selected === undefined && canExclude) return setExcluded([v]);
    const current = selected ?? all.map(([x]) => x);
    setSelected(current.includes(v) ? current.filter(x => x !== v) : [...current, v]);
  };
  // While searching, select or deselect only the visible values. Otherwise select all (remove the filter) or deselect all
  const setMatched = (on: boolean) => {
    if (!q) return column.setFilterValue(on ? undefined : []);
    const targets = matched.map(([v]) => v);
    if (excluded) {
      return setExcluded(on ? excluded.filter(v => !targets.includes(v)) : [...new Set([...excluded, ...targets])]);
    }
    if (contains === undefined && selected === undefined) {
      if (on) return;
      if (canExclude) return setExcluded(targets);
    }
    const current = contains !== undefined ? [] : (selected ?? all.map(([x]) => x));
    setSelected(on ? [...new Set([...current, ...targets])] : current.filter(v => !targets.includes(v)));
  };

  const [position] = useState(() => popoverPositionOf(anchor, POPOVER_MIN_WIDTH, POPOVER_HEIGHT));

  const text = search.trim();
  const applyContains = () => {
    if (!free || !text) return;
    column.setFilterValue({ contains: text });
    onClose();
  };

  // React events bubble up to the header even through a portal (stop them so a header click, i.e. sorting, does not run)
  const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();

  // ↑↓ move between checkboxes (Home and End to the first and last). ↑ on the first returns to the search input. Toggling stays with the checkbox's Space
  const searchInput = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const checkboxes = () => [...(list.current?.querySelectorAll<HTMLInputElement>('input[type="checkbox"]') ?? [])];
  const onListKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const boxes = checkboxes();
    const at = boxes.indexOf(e.target as HTMLInputElement);
    if (at < 0) return;
    const next =
      e.key === 'ArrowDown'
        ? boxes[Math.min(at + 1, boxes.length - 1)]
        : e.key === 'ArrowUp'
          ? at === 0
            ? searchInput.current
            : boxes[at - 1]
          : e.key === 'Home'
            ? boxes[0]
            : e.key === 'End'
              ? boxes[boxes.length - 1]
              : undefined;
    if (next === undefined) return;
    e.preventDefault();
    next?.focus();
  };

  return createPortal(
    <div ref={root} className="kz-grid-distinct" style={{ ...portalStyle, ...position, maxHeight: POPOVER_HEIGHT }} onClick={stop} onMouseDown={stop}>
      <input
        ref={searchInput}
        type="text"
        className="kz-grid-filter-input"
        placeholder={free ? m.distinct.searchOrEnter : m.distinct.search}
        autoFocus
        value={search}
        onFocus={e => e.currentTarget.select()}
        onChange={e => setSearch(e.target.value)}
        onKeyDown={e => {
          if (isComposingKey(e)) return;
          if (e.key === 'Enter') {
            e.preventDefault();
            applyContains();
          } else if (e.key === 'ArrowDown') {
            const first = checkboxes()[0];
            if (first) {
              e.preventDefault();
              first.focus();
            }
          }
        }}
      />
      {free && text && (
        <button type="button" className={`kz-grid-distinct-free${contains === text ? ' kz-grid-distinct-free-active' : ''}`} onClick={applyContains}>
          {formatMessage(m.distinct.contains, { text }, lang)}
        </button>
      )}
      <div className="kz-grid-distinct-actions">
        <button type="button" onClick={() => setMatched(true)}>
          {q ? m.distinct.selectMatched : m.distinct.selectAll}
        </button>
        <button type="button" onClick={() => setMatched(false)}>
          {q ? m.distinct.deselectMatched : m.distinct.deselectAll}
        </button>
      </div>
      {partial && <div className="kz-grid-distinct-note">{m.distinct.partial}</div>}
      <div ref={list} className="kz-grid-distinct-list" role="group" onKeyDown={onListKeyDown}>
        {shown.map(([v, count]) => (
          <label key={labelOf(v) + typeof v} className={`kz-grid-distinct-item${v === null ? ' kz-grid-distinct-blank' : ''}`}>
            <input type="checkbox" checked={isChecked(v)} onChange={() => toggle(v)} />
            <span className="kz-grid-distinct-label">{labelOf(v)}</span>
            {count !== undefined && <span className="kz-grid-distinct-count">{count}</span>}
          </label>
        ))}
        {loading && <div className="kz-grid-distinct-empty">{m.distinct.loading}</div>}
        {!loading && Boolean(error) && (
          <div className="kz-grid-distinct-empty">
            {m.distinct.loadFailed}
            <button type="button" className="kz-grid-distinct-retry" onClick={retry}>
              {m.distinct.retry}
            </button>
          </div>
        )}
        {!loading && !error && matched.length === 0 && <div className="kz-grid-distinct-empty">{m.distinct.noMatch}</div>}
        {matched.length > MAX_ITEMS && <div className="kz-grid-distinct-empty">{formatMessage(m.distinct.more, { n: matched.length - MAX_ITEMS }, lang)}</div>}
      </div>
      {filterValue !== undefined && (
        <button type="button" className="kz-grid-distinct-clear" onClick={() => column.setFilterValue(undefined)}>
          {m.filter.clear}
        </button>
      )}
    </div>,
    document.body,
  );
}
