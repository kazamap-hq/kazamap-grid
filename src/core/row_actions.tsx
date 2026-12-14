import { useEffect, useRef, type KeyboardEvent, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import type { Row } from '@tanstack/react-table';
import type { GridRowAction, KazamapColumnDef } from '../types';
import { useGridLocale } from './locales';
import { ACTIONS_COLUMN_ID } from './system_columns';
import { useDismiss } from './useDismiss';
import { formatKey } from './keyboard';
import { usePortalStyle } from './portal_style';

export interface RowActionsContext<TData> {
  actions: GridRowAction<TData>[];
  /** The original row passed in data (before pending edits are applied; same as onRowClick) */
  originalOf: (row: Row<TData>) => TData;
}

const stop = (e: React.SyntheticEvent) => e.stopPropagation();

/** Estimates full-width characters (CJK etc.) as about 1em wide and others as 0.6em */
const textWidth = (text: string, fontSize = 12) => [...text].reduce((w, c) => w + (/[\u0000-\u024f]/.test(c) ? 0.6 : 1) * fontSize, 0);

/** Button widths (26px for icons, text width plus padding for labels), 2px gaps, and 8px column padding */
export const defaultActionsWidth = (actions: GridRowAction<unknown>[]) =>
  Math.ceil(actions.filter(a => !a.menuOnly).reduce((w, a, i) => w + (a.icon ? 26 : textWidth(a.label) + 16) + (i ? 2 : 0), 0) + 8);

/** The row actions column (pinned right). `context` is a ref updated on every render (so an inline rowActions does not recreate the column) */
export const actionsColumn = <TData,>(context: RefObject<RowActionsContext<TData> | null>, width: number): KazamapColumnDef<TData> => ({
  id: ACTIONS_COLUMN_ID,
  size: width,
  minSize: width,
  enableSorting: false,
  enableColumnFilter: false,
  enableResizing: false,
  enableHiding: false,
  enablePinning: false,
  floatingFilter: false,
  hideInToolPanel: true,
  cellStyle: { padding: '0 4px', textOverflow: 'clip' },
  headerStyle: { padding: 0 },
  header: function RowActionsHeader() {
    const { messages: m } = useGridLocale();
    return <span className="kz-grid-visually-hidden">{m.rowActions.header}</span>;
  },
  cell: function RowActionsCell({ row }) {
    const ctx = context.current;
    if (!ctx) return null;
    const original = ctx.originalOf(row);
    return (
      // Not a row click (selection, onRowClick) or double click (editing)
      <div className="kz-grid-row-actions" onClick={stop} onDoubleClick={stop}>
        {ctx.actions
          .filter(a => !a.menuOnly && !a.hidden?.(original))
          .map(a => (
            <button
              key={a.id}
              type="button"
              className={`kz-grid-row-action${a.icon ? ' kz-grid-row-action-icon' : ''}${a.danger ? ' kz-grid-row-action-danger' : ''}`}
              title={a.icon ? a.label : undefined}
              aria-label={a.label}
              disabled={a.disabled?.(original)}
              // From the keyboard, use the row actions menu or shortcuts
              tabIndex={-1}
              onClick={() => a.onClick(original, row.id)}
            >
              {a.icon ?? a.label}
            </button>
          ))}
      </div>
    );
  },
});

const MENU_WIDTH = 180;
/** Approximate item height (to keep the menu inside the viewport) */
const MENU_ITEM_HEIGHT = 28;

/** The row context menu (all actions available for the row, including menuOnly ones) */
export function RowActionsMenu<TData>({
  x,
  y,
  row,
  rowId,
  actions,
  onClose,
}: {
  /** Where it opened (viewport coordinates) */
  x: number;
  y: number;
  row: TData;
  rowId: string;
  /** Actions excluding hidden ones */
  actions: GridRowAction<TData>[];
  onClose: () => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const portalStyle = usePortalStyle();
  useDismiss(onClose, [root]);
  const height = actions.length * MENU_ITEM_HEIGHT + 14;

  // Focus the first enabled item on open. ↑↓, Home, and End move between items (Enter and Space click the button; Esc is handled by useDismiss)
  const items = () => [...(root.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];
  useEffect(() => items()[0]?.focus({ preventScroll: true }), []); // eslint-disable-line react-hooks/exhaustive-deps
  const onKeyDown = (e: KeyboardEvent) => {
    const list = items();
    const i = list.indexOf(document.activeElement as HTMLButtonElement);
    const next =
      e.key === 'ArrowDown'
        ? list[(i + 1) % list.length]
        : e.key === 'ArrowUp'
          ? list[(i - 1 + list.length) % list.length]
          : e.key === 'Home'
            ? list[0]
            : e.key === 'End'
              ? list[list.length - 1]
              : undefined;
    if (e.key === 'Tab') e.preventDefault();
    if (!next) return;
    e.preventDefault();
    next.focus({ preventScroll: true });
  };

  return createPortal(
    <div
      ref={root}
      className="kz-grid-menu"
      role="menu"
      style={{
        ...portalStyle,
        left: Math.max(8, Math.min(x, window.innerWidth - MENU_WIDTH - 8)),
        top: Math.max(8, Math.min(y, window.innerHeight - height - 8)),
        minWidth: MENU_WIDTH,
      }}
      onContextMenu={e => e.preventDefault()}
      onKeyDown={onKeyDown}
    >
      {actions.map(a => (
        <button
          key={a.id}
          type="button"
          role="menuitem"
          className={`kz-grid-menu-item kz-grid-menu-action${a.danger ? ' kz-grid-menu-item-danger' : ''}`}
          disabled={a.disabled?.(row)}
          onClick={() => {
            onClose();
            a.onClick(row, rowId);
          }}
        >
          <span className="kz-grid-menu-action-icon" aria-hidden="true">
            {a.icon}
          </span>
          <span className="kz-grid-menu-action-label">{a.label}</span>
          {a.shortcut && <kbd className="kz-grid-menu-action-key">{formatKey(Array.isArray(a.shortcut) ? a.shortcut[0] : a.shortcut)}</kbd>}
        </button>
      ))}
    </div>,
    document.body,
  );
}
