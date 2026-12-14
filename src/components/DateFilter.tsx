import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Column } from '@tanstack/react-table';
import { useDismiss } from '../core/useDismiss';
import { popoverPositionOf } from '../core/popover';
import { useDebouncedFilter } from '../core/useDebouncedFilter';
import { dateFilterSummary, dateRangeEnd, dateRangeStart, type DateFilterValue } from '../core/date';
import { useGridLocale } from '../core/locales';
import { usePortalStyle } from '../core/portal_style';

const POPOVER_MIN_WIDTH = 200;
/** The date-time input is wider than the date input */
const POPOVER_MIN_WIDTH_WITH_TIME = 250;
const POPOVER_HEIGHT = 150;

export interface DateFilterProps<TData> {
  column: Column<TData, unknown>;
  debounceMs?: number;
  /** Filter down to the time (minutes) (makes the inputs date-time) */
  withTime?: boolean;
  /** Accessible name of the input and buttons */
  label?: string;
}

/** Date floating filter. The column is narrow, so it is a summary button that opens a popover with From, To (and [Blank]) */
export function DateFilter<TData>({ column, debounceMs, withTime, label }: DateFilterProps<TData>) {
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const filterValue = column.getFilterValue() as DateFilterValue | undefined;
  const summary = dateFilterSummary(filterValue, useGridLocale());
  return (
    <>
      <button
        ref={anchor}
        type="button"
        className={`kz-grid-filter-input kz-grid-distinct-button${filterValue !== undefined ? ' kz-grid-distinct-active' : ''}`}
        title={filterValue ? summary : undefined}
        aria-label={label && `${label} ${summary}`}
        aria-expanded={open}
        onClick={() => setOpen(o => !o)}
      >
        <span>{summary}</span>
        <span aria-hidden="true">▾</span>
      </button>
      {open && anchor.current && <DatePopover column={column} debounceMs={debounceMs} withTime={withTime} anchor={anchor.current} onClose={() => setOpen(false)} />}
    </>
  );
}

const toDraft = (v: unknown): DateFilterValue => ({ ...(v as DateFilterValue | undefined) });
const toFilter = ({ from, to, blank }: DateFilterValue): DateFilterValue | undefined => (blank ? { blank } : from || to ? { ...(from && { from }), ...(to && { to }) } : undefined);

function DatePopover<TData>({ column, debounceMs, withTime, anchor, onClose }: DateFilterProps<TData> & { anchor: HTMLElement; onClose: () => void }) {
  const portalStyle = usePortalStyle();
  const { messages: m } = useGridLocale();
  const root = useRef<HTMLDivElement>(null);
  useDismiss(onClose, [root, anchor], anchor);
  const [position] = useState(() => popoverPositionOf(anchor, withTime ? POPOVER_MIN_WIDTH_WITH_TIME : POPOVER_MIN_WIDTH, POPOVER_HEIGHT));
  // A pending update is applied by useDebouncedFilter on close
  const { draft, setDraft, flush } = useDebouncedFilter(column, toDraft, toFilter, debounceMs);
  // Match the input's format (so a stored value shows whether it is a date or a date-time)
  const from = !draft.from ? '' : withTime ? dateRangeStart(draft.from) : draft.from.slice(0, 10);
  const to = !draft.to ? '' : withTime ? dateRangeEnd(draft.to) : draft.to.slice(0, 10);
  const inputType = withTime ? 'datetime-local' : 'date';
  const reversed = Boolean(from && to && from > to);

  // React events bubble up to the header even through a portal (stop them so a header click, i.e. sorting, does not run)
  const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      flush();
      onClose();
    }
  };

  return createPortal(
    <div ref={root} className="kz-grid-distinct kz-grid-date-filter" style={{ ...portalStyle, ...position }} onClick={stop} onMouseDown={stop}>
      <label className="kz-grid-date-filter-field">
        <span>{m.date.from}</span>
        <input
          type={inputType}
          className="kz-grid-filter-input"
          autoFocus
          disabled={draft.blank}
          max={to || undefined}
          value={from}
          onChange={e => setDraft({ ...draft, from: e.target.value || undefined })}
          onKeyDown={onKeyDown}
        />
      </label>
      <label className="kz-grid-date-filter-field">
        <span>{m.date.to}</span>
        <input
          type={inputType}
          className="kz-grid-filter-input"
          disabled={draft.blank}
          min={from || undefined}
          aria-invalid={reversed}
          title={reversed ? m.date.reversed : undefined}
          value={to}
          onChange={e => setDraft({ ...draft, to: e.target.value || undefined })}
          onKeyDown={onKeyDown}
        />
      </label>
      <label className="kz-grid-distinct-item kz-grid-distinct-blank">
        <input type="checkbox" checked={Boolean(draft.blank)} onChange={e => setDraft({ ...draft, blank: e.target.checked || undefined }, { immediate: true })} />
        <span className="kz-grid-distinct-label">{m.filter.blankOnly}</span>
      </label>
      {(draft.from || draft.to || draft.blank) && (
        <button type="button" className="kz-grid-distinct-clear" onClick={() => setDraft({}, { immediate: true })}>
          {m.filter.clear}
        </button>
      )}
    </div>,
    document.body,
  );
}
