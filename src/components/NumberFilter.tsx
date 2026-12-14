import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Column } from '@tanstack/react-table';
import type { FilterOperator } from '../types';
import { useDismiss } from '../core/useDismiss';
import { useDebouncedFilter } from '../core/useDebouncedFilter';
import { NUMBER_FILTER_OPS, numberFilterLabelOf, numberFilterTextFor, parseNumberFilter, type NumberFilterOp, type NumberFilterValue } from '../core/number_filter';
import { formatMessage, useGridLocale } from '../core/locales';
import { isComposingKey } from '../core/ime';
import { usePortalStyle } from '../core/portal_style';

/** Hold this long to open the list */
const LONG_PRESS_MS = 450;

const INITIAL_OPS: Partial<Record<FilterOperator, NumberFilterOp>> = { equals: 'eq', gte: 'gte', lte: 'lte', between: 'range' };

export interface NumberFilterProps<TData> {
  column: Column<TData, unknown>;
  operator?: FilterOperator;
  placeholder?: string;
  debounceMs?: number;
  /** Accessible name of the input and buttons */
  label?: string;
}

interface Draft {
  op: NumberFilterOp;
  text: string;
}

/**
 * Number floating filter. Each click of the left button cycles = ≧ ≦ > < ≠ 〜 (range) [Blank]. Long-press or right-click to pick from a list.
 * The input also accepts ">9" ">=9" "1 to 9" (the button then shows that operator)
 */
export function NumberFilter<TData>({ column, operator, placeholder, debounceMs, label: filterLabel }: NumberFilterProps<TData>) {
  const { lang, messages: m } = useGridLocale();
  // The filter is removed while there is no value, so the chosen operator is kept in the draft
  const toDraft = (v: unknown): Draft => {
    const f = v as NumberFilterValue | undefined;
    return {
      op: f?.op ?? (operator && INITIAL_OPS[operator]) ?? 'eq',
      text: f?.op === 'range' ? `${f.min ?? ''}${m.number.rangeSeparator}${f.max ?? ''}` : f?.value !== undefined ? String(f.value) : '',
    };
  };
  // The filter is removed while the input cannot be parsed
  const toFilter = ({ op, text }: Draft) => parseNumberFilter(op, text) ?? undefined;
  const { draft, setDraft, flush } = useDebouncedFilter(column, toDraft, toFilter, debounceMs);
  const parsed = parseNumberFilter(draft.op, draft.text);
  const invalid = parsed === null;
  // Show the operator or range typed in the input, if any
  const op = parsed?.op ?? draft.op;

  // Operator changes apply immediately
  const select = (next: NumberFilterOp) => setDraft({ op: next, text: numberFilterTextFor(next, draft.op, draft.text) }, { immediate: true });
  const cycle = () => select(NUMBER_FILTER_OPS[(NUMBER_FILTER_OPS.indexOf(op) + 1) % NUMBER_FILTER_OPS.length]);

  const button = useRef<HTMLButtonElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // When a long-press opened the list, the click on release does not cycle
  const longPressed = useRef(false);
  useEffect(() => () => clearTimeout(timer.current), []);
  const pressStart = () => {
    longPressed.current = false;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      longPressed.current = true;
      setMenuOpen(true);
    }, LONG_PRESS_MS);
  };
  const pressEnd = () => clearTimeout(timer.current);

  const label = numberFilterLabelOf(op, m);
  const opHint = formatMessage(m.number.opHint, { op: label.title }, lang);

  return (
    <div className="kz-grid-number-filter">
      <button
        ref={button}
        type="button"
        className={`kz-grid-number-op${op === 'blank' ? ' kz-grid-number-op-blank' : ''}`}
        title={opHint}
        // A name makes title unread, so include the current operator (and how to change it)
        aria-label={filterLabel && `${filterLabel} ${opHint}`}
        aria-haspopup="listbox"
        aria-expanded={menuOpen}
        onPointerDown={pressStart}
        onPointerUp={pressEnd}
        onPointerLeave={pressEnd}
        onClick={() => {
          if (longPressed.current) {
            longPressed.current = false;
            return;
          }
          cycle();
        }}
        onContextMenu={e => {
          e.preventDefault();
          clearTimeout(timer.current);
          setMenuOpen(true);
        }}
      >
        {label.symbol}
      </button>
      {menuOpen && button.current && (
        <OpMenu
          anchor={button.current}
          current={op}
          onSelect={o => {
            select(o);
            setMenuOpen(false);
          }}
          onClose={() => setMenuOpen(false)}
        />
      )}
      <input
        type="text"
        inputMode={op === 'range' ? 'text' : 'decimal'}
        className="kz-grid-filter-input"
        aria-label={filterLabel}
        aria-invalid={invalid}
        disabled={op === 'blank'}
        placeholder={op === 'blank' ? '' : op === 'range' ? m.number.rangePlaceholder : (placeholder ?? m.number.placeholder)}
        title={op === 'range' ? m.number.rangeHint : m.number.hint}
        value={op === 'blank' ? '' : draft.text}
        onChange={e => setDraft({ ...draft, text: e.target.value })}
        onKeyDown={e => {
          if (e.key === 'Enter' && !isComposingKey(e)) flush();
        }}
      />
    </div>
  );
}

interface OpMenuProps {
  anchor: HTMLElement;
  current: NumberFilterOp;
  onSelect: (op: NumberFilterOp) => void;
  onClose: () => void;
}

function OpMenu({ anchor, current, onSelect, onClose }: OpMenuProps) {
  const portalStyle = usePortalStyle();
  const { messages: m } = useGridLocale();
  const root = useRef<HTMLDivElement>(null);
  useDismiss(onClose, [root, anchor], anchor);
  const [position] = useState(() => {
    const r = anchor.getBoundingClientRect();
    return { top: r.bottom + 4, left: Math.min(r.left, window.innerWidth - 168) };
  });
  return createPortal(
    <div ref={root} className="kz-grid-menu kz-grid-number-menu" role="listbox" style={{ ...portalStyle, ...position }}>
      {NUMBER_FILTER_OPS.map(o => (
        <button
          key={o}
          type="button"
          role="option"
          aria-selected={o === current}
          autoFocus={o === current}
          className={`kz-grid-menu-item${o === current ? ' kz-grid-menu-item-active' : ''}`}
          onClick={() => onSelect(o)}
        >
          <span className="kz-grid-number-menu-symbol">{numberFilterLabelOf(o, m).symbol}</span>
          {numberFilterLabelOf(o, m).title}
        </button>
      ))}
    </div>,
    document.body,
  );
}
