import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import type { CellEditorProps } from '../types';
import { isEqualValue } from '../core/edit_buffer';
import { chipColorOf } from './Chip';
import { collatorOf, formatMessage, useGridLocale } from '../core/locales';
import { isComposingKey } from '../core/ime';
import { movedToControl, usePointerDown } from '../core/editor_focus';
import { usePortalStyle } from '../core/portal_style';

/** Number of suggestions shown */
const MAX_SUGGESTIONS = 8;
const MIN_WIDTH = 280;
const MARGIN = 8;
/** Tag separators (typed or pasted; the Japanese comma "、" also separates) */
const SEPARATOR_RE = /[,、]/;

/**
 * Editor for list (string array) columns. Enter or a comma ("、" too) adds a tag, Backspace (when the input is empty) removes the last one,
 * Esc cancels, and moving focus outside commits. With options and disableFree, tags not in the list cannot be committed
 */
export function TagEditor<TData>({ value, column, title, onCommit, onCancel, getColumnValues }: CellEditorProps<TData>) {
  const portalStyle = usePortalStyle();
  const { lang, messages: m } = useGridLocale();
  const initial = useMemo(() => (Array.isArray(value) ? value.map(String) : []), [value]);
  const [tags, setTags] = useState<string[]>(initial);
  const [text, setText] = useState('');
  const [active, setActive] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const anchor = useRef<HTMLSpanElement>(null);
  const position = useCellPosition(anchor, box);

  const options = column.options;
  const restricted = Boolean(column.disableFree && options);
  const isInvalid = (t: string) => restricted && !options!.includes(t);

  // Suggestions: options when given, otherwise the values in the data
  const pool = useMemo(() => {
    if (options) return options;
    const values = new Set<string>();
    getColumnValues('all').forEach(({ value: v }) => {
      if (Array.isArray(v)) v.forEach(x => values.add(String(x)));
    });
    return [...values].sort(collatorOf(lang).compare);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once, on open
  const q = text.trim().toLowerCase();
  const suggestions = pool.filter(s => !tags.includes(s) && s.toLowerCase().includes(q)).slice(0, MAX_SUGGESTIONS);

  const addAll = (items: string[]) => {
    setTags(prev => items.map(t => t.trim()).reduce((acc, t) => (t && !acc.includes(t) ? [...acc, t] : acc), prev));
    setText('');
    setActive(0);
  };
  const add = (t: string) => addAll([t]);
  const remove = (i: number) => setTags(prev => prev.filter((_, j) => j !== i));

  /** The value to commit. Empty is [] when allowEmpty, null when nullable, otherwise it cannot be committed (undefined) */
  const resolve = (list: string[]): { value: unknown } | undefined => {
    if (list.some(isInvalid)) return undefined;
    if (list.length) return { value: list };
    if (column.allowEmpty) return { value: [] };
    return column.nullable ? { value: null } : undefined;
  };
  const pendingText = text.trim();
  const pending = pendingText && !tags.includes(pendingText) ? [...tags, pendingText] : tags;
  const result = resolve(pending);
  // A commit was attempted but failed (shows why; keeps the committed tags and the pending input, and stays open to be fixed)
  const [attempted, setAttempted] = useState(false);
  const pointerDown = usePointerDown();
  const textInvalid = Boolean(pendingText) && isInvalid(pendingText);
  const reason = result ? undefined : tags.some(isInvalid) ? m.tags.notInList : textInvalid ? m.tags.tagNotInList : m.tags.cannotBeEmpty;

  // Commits on both an outside click and focus moving outside, so the second does nothing
  const done = useRef(false);
  const cancel = () => {
    if (done.current) return;
    done.current = true;
    onCancel();
  };
  /** true when committed (or cancelled and closed). false when it cannot commit and stays open */
  const commit = (): boolean => {
    if (done.current) return true;
    if (isEqualValue(pending, initial)) {
      cancel();
      return true;
    }
    if (!result) {
      setAttempted(true);
      return false;
    }
    done.current = true;
    onCommit(result.value);
    return true;
  };
  const latestCommit = useRef(commit);
  latestCommit.current = commit;
  // Commits on an outside click even when the input has no focus (e.g. the window was inactive right after opening)
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) void latestCommit.current();
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    e.stopPropagation();
    // Enter that confirms IME composition does not make a tag
    if (isComposingKey(e)) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      cancel();
      return;
    }
    if (e.key === 'ArrowDown' && suggestions.length) {
      e.preventDefault();
      setActive(a => (a + 1) % suggestions.length);
      return;
    }
    if (e.key === 'ArrowUp' && suggestions.length) {
      e.preventDefault();
      setActive(a => (a - 1 + suggestions.length) % suggestions.length);
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      // Ignore key repeat (when opened from the grid with Enter held, it does not close right away)
      if (e.repeat) return;
      if (q && suggestions[active]) add(suggestions[active]);
      else if (q) add(text);
      // While it cannot commit (a tag not in the list, cannot be empty), Enter does not close but shows why so it can be fixed
      else commit();
      return;
    }
    if (e.key === 'Backspace' && text === '' && tags.length) {
      e.preventDefault();
      remove(tags.length - 1);
    }
  };

  return (
    <>
      {/* Marker to find the cell's position (the editor is rendered in body so the grid does not clip it) */}
      <span ref={anchor} hidden />
      {createPortal(
        <div
          ref={box}
          style={{ ...portalStyle, ...position }}
          className={`kz-grid-tag-editor${result ? '' : ' kz-grid-tag-editor-invalid'}`}
          title={reason}
          onClick={e => e.stopPropagation()}
          onDoubleClick={e => e.stopPropagation()}
          // Clicking inside the box (tag text or padding) keeps focus on the input
          onMouseDown={e => {
            if (e.target instanceof HTMLInputElement) return;
            e.preventDefault();
            box.current?.querySelector('input')?.focus();
          }}
          // Focus moving inside the box (a tag's × or a suggestion) does not commit
          onBlur={e => {
            if (box.current?.contains(e.relatedTarget as Node)) return;
            if (commit()) return;
            // It stays open, so return focus so Esc can discard (not taken on an outside click or when moving to another input or button)
            if (pointerDown.current || movedToControl(e.relatedTarget)) return;
            requestAnimationFrame(() => {
              const input = box.current?.querySelector('input');
              if (input && document.hasFocus()) input.focus({ preventScroll: true });
            });
          }}
        >
          <div className="kz-grid-tag-editor-field">
            {tags.map((t, i) => (
              <span
                key={t}
                className={`kz-grid-chip kz-grid-tag${isInvalid(t) ? ' kz-grid-tag-invalid' : ''}`}
                style={{ '--kz-chip-color': chipColorOf(t, column.colors) } as CSSProperties}
                title={isInvalid(t) ? m.tags.tagNotInList : undefined}
              >
                {t}
                <button type="button" tabIndex={-1} aria-label={formatMessage(m.tags.remove, { tag: t }, lang)} onMouseDown={e => e.preventDefault()} onClick={() => remove(i)}>
                  ×
                </button>
              </span>
            ))}
            <input
              autoFocus
              aria-label={title}
              className={`kz-grid-tag-editor-input${textInvalid ? ' kz-grid-tag-editor-input-invalid' : ''}`}
              aria-invalid={textInvalid || undefined}
              placeholder={tags.length ? '' : restricted ? m.tags.pick : m.tags.placeholder}
              value={text}
              onChange={e => {
                const v = e.target.value;
                if (!SEPARATOR_RE.test(v)) {
                  setText(v);
                  setActive(0);
                  return;
                }
                // Text before a separator becomes tags; text after the last separator stays as input
                const parts = v.split(SEPARATOR_RE);
                const rest = parts.pop() ?? '';
                addAll(parts);
                setText(rest);
              }}
              onKeyDown={onKeyDown}
            />
          </div>
          {attempted && reason && (
            <div className="kz-grid-tag-editor-error" role="alert">
              {reason}
              <span className="kz-grid-tag-editor-error-hint">{m.editor.discardHint}</span>
              <button type="button" className="kz-grid-editor-discard" tabIndex={-1} onMouseDown={e => e.preventDefault()} onClick={cancel}>
                {m.editor.discard}
              </button>
            </div>
          )}
          {suggestions.length > 0 && (
            <div className="kz-grid-tag-suggestions" role="listbox">
              {suggestions.map((s, i) => (
                <button
                  key={s}
                  type="button"
                  role="option"
                  aria-selected={i === active && Boolean(q)}
                  tabIndex={-1}
                  className={`kz-grid-tag-suggestion${i === active && q ? ' kz-grid-tag-suggestion-active' : ''}`}
                  onMouseDown={e => e.preventDefault()}
                  onClick={() => add(s)}
                >
                  <span className="kz-grid-chip" style={{ '--kz-chip-color': chipColorOf(s, column.colors) } as CSSProperties}>
                    {s}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>,
        document.body,
      )}
    </>
  );
}

/**
 * Places the editor at the cell (position: fixed). Shifts left if it does not fit on the right, and up if it does not fit below.
 * Repositions whenever scrolling, the window size or the editor size (tags or suggestions added or removed) changes
 */
function useCellPosition(anchor: RefObject<HTMLElement | null>, box: RefObject<HTMLElement | null>): CSSProperties {
  const [position, setPosition] = useState<CSSProperties>({ visibility: 'hidden' });
  useLayoutEffect(() => {
    const cell = anchor.current?.parentElement;
    if (!cell) return;
    const update = () => {
      const r = cell.getBoundingClientRect();
      const width = Math.max(r.width, MIN_WIDTH);
      // Width changes height (tags wrap), so set the width before measuring
      if (box.current) box.current.style.width = `${width}px`;
      const height = box.current?.offsetHeight ?? r.height;
      const top = r.top + height <= window.innerHeight - MARGIN ? r.top : Math.max(MARGIN, r.bottom - height);
      const left = Math.max(MARGIN, Math.min(r.left, window.innerWidth - width - MARGIN));
      setPosition({ top, left, width, minHeight: r.height });
    };
    update();
    const observer = new ResizeObserver(update);
    if (box.current) observer.observe(box.current);
    window.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once, on open
  return position;
}
