import { useId, useLayoutEffect, useRef, useState, type FocusEvent, type KeyboardEvent, type PointerEvent } from 'react';
import type { CellEditorProps } from '../types';
import { blankFromNull, editKindOf, fromDraft, toDraft } from '../core/cell_value';
import { booleanLabelsOf, readBoolean, writeBoolean } from '../core/boolean';
import { toDate, toDateKey } from '../core/date';
import { useGridLocale } from '../core/locales';
import { isComposingKey } from '../core/ime';
import { movedToControl, usePointerDown } from '../core/editor_focus';

const dateDraftOf = (value: unknown, timeZone?: string) => {
  // Keep a YYYY-MM-DD value as is (so the time zone doesn't shift the day)
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const d = toDate(value);
  return d ? toDateKey(d, timeZone) : toDraft(value);
};

/** Minimum width of the editor box. Wider than the cell so the input (and the NULL button) isn't squeezed in narrow columns (the date picker is wider still) */
const MIN_WIDTH = 120;
const MIN_WIDTHS: Partial<Record<string, number>> = { date: 150 };
/** If there is less room than this to the right of the box for widening it with the handle, put the handle on the left and widen to the left */
const MIN_ROOM_RIGHT = 40;
/** Minimum height of the multiline input (when shrinking it with the handle) */
const MIN_TEXTAREA_HEIGHT = 24;

/** Edges of the grid's visible area (excluding scrollbars): where the box may be shown */
const viewportBoundsOf = (el: HTMLElement) => {
  const viewport = el.closest<HTMLElement>('.kz-grid-scroll-viewport');
  if (!viewport) return undefined;
  const v = viewport.getBoundingClientRect();
  const left = v.left + viewport.clientLeft;
  const top = v.top + viewport.clientTop;
  return { left, right: left + viewport.clientWidth, bottom: top + viewport.clientHeight };
};

/** Position and width of the box (from the cell's left edge). `anchor` is the edge that stays put (the handle is on the other side) */
interface BoxGeometry {
  left: number;
  width: number;
  anchor: 'left' | 'right';
}

/**
 * Editor laid over a cell. Enter commits, Esc cancels, losing focus commits.
 * Committing an unchanged draft does nothing (a different spelling of the same value isn't a change).
 * A draft that can't be parsed doesn't close on Enter or blur (a red border and the reason are shown so it can be fixed; discard with Esc or the button next to the reason)
 */
export function CellEditor<TData>({ value, column, title, multiline, onCommit, onCancel }: CellEditorProps<TData>) {
  const { messages: m, timeZone } = useGridLocale();
  const kind = editKindOf(column.dataType);
  const options = column.options ?? (typeof column.floatingFilter === 'object' ? column.floatingFilter.options : undefined) ?? [];
  // The date input only accepts YYYY-MM-DD, so a Date, epoch or timestamp is shown as a date (the time is dropped when the date is changed)
  // boolean is read with the column's `booleanValues` (1 / 0 etc.); a value that is neither is shown as is
  const initial = kind === 'date' ? dateDraftOf(value, timeZone) : toDraft(kind === 'boolean' ? (readBoolean(value, column) ?? value) : value);
  const [draft, setDraft] = useState(initial);
  const result = fromDraft(kind, draft, { options, nullable: column.nullable, allowEmpty: column.allowEmpty });
  const error = result.error;
  // A commit was attempted and the draft couldn't be parsed (show the reason; while typing, only the border turns red)
  const [attempted, setAttempted] = useState(false);
  const pointerDown = usePointerDown();
  const errorId = useId();
  const reason = error && attempted ? m.editor.errors[error] : undefined;
  const choices = kind === 'boolean' ? ['true', 'false'] : options;
  const labels = booleanLabelsOf(column, m);
  // Multiline input (text columns only). Its height follows the content and overflows below the cell when taller
  const isMultiline = Boolean(multiline) && kind === 'text';
  const textarea = useRef<HTMLTextAreaElement>(null);
  // Once the height is set with the handle, stop growing it to fit the content
  const manualHeight = useRef(false);
  useLayoutEffect(() => {
    const el = textarea.current;
    if (!el || manualHeight.current) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + 4}px`;
  }, [draft]);
  // The textarea gets focus before its value is set, so selecting all in onFocus doesn't work
  useLayoutEffect(() => textarea.current?.select(), []);
  // When the box is wider than the cell and goes past the right edge of the grid's visible area, shift it left by that much (not past the left edge).
  // When wider than the cell, give it a border and shadow so it looks raised (to make clear it overlaps neighboring cells)
  const minWidth = MIN_WIDTHS[kind] ?? MIN_WIDTH;
  const box = useRef<HTMLDivElement>(null);
  const cellWidth = useRef(0);
  // Until measured, leave it to the CSS (inset: 0 and min-width)
  const [geometry, setGeometry] = useState<BoxGeometry | null>(null);
  useLayoutEffect(() => {
    const el = box.current;
    const cell = el?.parentElement;
    if (!el || !cell) return;
    const r = el.getBoundingClientRect();
    const c = cell.getBoundingClientRect();
    cellWidth.current = c.width;
    const bounds = viewportBoundsOf(el);
    const over = bounds ? r.right - bounds.right : 0;
    setGeometry(
      bounds && over > -MIN_ROOM_RIGHT
        ? { left: -Math.max(0, Math.min(over, r.left - bounds.left)), width: r.width, anchor: 'right' }
        : { left: 0, width: r.width, anchor: 'left' },
    );
  }, []);
  const floating = geometry !== null && geometry.width > cellWidth.current + 1;

  // Text columns can be resized with the handle (one line: width only; multiline: both). Not past the left and right edges of the visible area
  const resizable = kind === 'text' && geometry !== null;
  const startResize = (e: PointerEvent<HTMLDivElement>) => {
    const el = box.current;
    const cell = el?.parentElement;
    if (!el || !cell || !geometry) return;
    // Keep focus in the input (losing it commits)
    e.preventDefault();
    e.stopPropagation();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    const cellLeft = cell.getBoundingClientRect().left;
    const bounds = viewportBoundsOf(el);
    const min = Math.max(minWidth, cellWidth.current);
    const start = { x: e.clientX, y: e.clientY, ...geometry };
    const right = start.left + start.width;
    const ta = textarea.current;
    const startHeight = ta?.offsetHeight ?? 0;
    const maxHeight = ta && bounds ? Math.max(startHeight, bounds.bottom - ta.getBoundingClientRect().top - 4) : Infinity;
    const clamp = (n: number, max: number) => Math.max(min, Math.min(n, Math.max(min, max)));
    const move = (ev: globalThis.PointerEvent) => {
      const dx = ev.clientX - start.x;
      if (start.anchor === 'left') {
        const width = clamp(start.width + dx, bounds ? bounds.right - cellLeft - start.left : Infinity);
        setGeometry({ anchor: 'left', left: start.left, width });
      } else {
        const width = clamp(start.width - dx, bounds ? right - (bounds.left - cellLeft) : Infinity);
        setGeometry({ anchor: 'right', left: right - width, width });
      }
      if (ta) {
        manualHeight.current = true;
        ta.style.maxHeight = 'none';
        ta.style.height = `${Math.max(MIN_TEXTAREA_HEIGHT, Math.min(startHeight + ev.clientY - start.y, maxHeight))}px`;
      }
    };
    const end = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', end);
      handle.removeEventListener('pointercancel', end);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  };
  const handleSide = geometry?.anchor === 'right' ? 'start' : 'end';

  /** true when committed (or cancelled and closed). false when the draft can't be parsed and the editor stays open */
  const commit = (fromEnter = false): boolean => {
    // In columns without a NULL button, pressing Enter on a NULL cell left empty commits an empty string (a plain blur does nothing)
    if (fromEnter && draft === '' && blankFromNull(column, value)) {
      onCommit('');
      return true;
    }
    if (draft === initial) {
      onCancel();
      return true;
    }
    if (error) {
      setAttempted(true);
      return false;
    }
    onCommit(typeof result.value === 'boolean' ? writeBoolean(result.value, column) : result.value);
    return true;
  };

  const common = {
    autoFocus: true,
    className: `kz-grid-cell-editor${error ? ' kz-grid-cell-editor-invalid' : ''}`,
    onBlur: (e: FocusEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
      if (commit()) return;
      // The editor stays open, so give focus back so Esc can discard (not when clicking outside or moving to another input or button)
      const el = e.currentTarget;
      if (pointerDown.current || movedToControl(e.relatedTarget)) return;
      requestAnimationFrame(() => {
        if (el.isConnected && document.hasFocus()) el.focus({ preventScroll: true });
      });
    },
    // Select everything on open (typing replaces it)
    onFocus: (e: FocusEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
      if (!(e.currentTarget instanceof HTMLSelectElement)) e.currentTarget.select();
    },
    onKeyDown: (e: KeyboardEvent) => {
      e.stopPropagation();
      // Enter that confirms IME composition doesn't commit. In multiline, Shift+Enter inserts a newline
      if (isComposingKey(e)) return;
      if (e.key === 'Enter' && isMultiline && e.shiftKey) return;
      // Auto-repeat doesn't commit (so opening the editor by holding Enter in the grid doesn't close it right away)
      if (e.key === 'Enter') {
        e.preventDefault();
        if (!e.repeat) commit(true);
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      }
    },
    'aria-label': title,
    title: error ? m.editor.invalid : undefined,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': reason ? errorId : undefined,
  };

  return (
    <div
      ref={box}
      className={`kz-grid-cell-editor-box${isMultiline ? ' kz-grid-cell-editor-box-multiline' : ''}${floating ? ' kz-grid-cell-editor-box-floating' : ''}${resizable ? ` kz-grid-cell-editor-box-resizable-${handleSide}` : ''}`}
      style={geometry ? { minWidth, left: geometry.left, width: geometry.width, right: 'auto' } : { minWidth }}
      onClick={e => e.stopPropagation()}
      onDoubleClick={e => e.stopPropagation()}
    >
      {kind === 'select' || kind === 'boolean' ? (
        <select {...common} value={draft} onChange={e => setDraft(e.target.value)}>
          {column.nullable && <option value="">{m.editor.nullOption}</option>}
          {/* Also show the current value when it isn't one of the options (NULL etc.) */}
          {!choices.includes(draft) && !(column.nullable && draft === '') && <option value={draft}>{draft || m.editor.unset}</option>}
          {choices.map(opt => (
            <option key={opt} value={opt}>
              {kind === 'boolean' ? labels[opt as 'true' | 'false'] : opt}
            </option>
          ))}
        </select>
      ) : isMultiline ? (
        <textarea {...common} ref={textarea} rows={1} value={draft} onChange={e => setDraft(e.target.value)} />
      ) : (
        <input {...common} type={kind === 'date' ? 'date' : 'text'} inputMode={kind === 'number' ? 'decimal' : undefined} value={draft} onChange={e => setDraft(e.target.value)} />
      )}
      {column.nullable && column.enableNullButton !== false && (
        // Keep mousedown from blurring (= committing) first
        <button
          type="button"
          className="kz-grid-cell-editor-null"
          title={m.editor.setNull}
          onMouseDown={e => e.preventDefault()}
          onClick={() => (value === null ? onCancel() : onCommit(null))}
        >
          NULL
        </button>
      )}
      {reason && (
        <div id={errorId} className="kz-grid-cell-editor-error" role="alert">
          {reason}
          <span className="kz-grid-cell-editor-error-hint">{m.editor.discardHint}</span>
          {/* So it can be discarded on devices without Esc (software keyboards) */}
          <button type="button" className="kz-grid-editor-discard" onMouseDown={e => e.preventDefault()} onClick={onCancel}>
            {m.editor.discard}
          </button>
        </div>
      )}
      {resizable && (
        <div
          className={`kz-grid-cell-editor-resize kz-grid-cell-editor-resize-${handleSide}${isMultiline ? ' kz-grid-cell-editor-resize-corner' : ''}`}
          aria-hidden
          onPointerDown={startResize}
          onMouseDown={e => e.preventDefault()}
        />
      )}
    </div>
  );
}
