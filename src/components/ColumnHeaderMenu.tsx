import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useDismiss } from '../core/useDismiss';
import { useGridLocale } from '../core/locales';
import { isComposingKey } from '../core/ime';
import { usePortalStyle } from '../core/portal_style';
import type { GridHeaderMenuAction } from '../types';

export interface ColumnHeaderMenuProps {
  /** Where it opened (viewport coordinates) */
  x: number;
  y: number;
  /** Column id (passed to onClick of the added items) */
  columnId: string;
  title: string;
  width: number;
  /** The pinned side. undefined for columns that cannot be pinned (not shown in the menu) */
  pinned?: PinSide;
  onPin: (side: PinSide) => void;
  onWidthChange: (width: number) => void;
  onAutoSize: () => void;
  /** Autosize all (visible) columns */
  onAutoSizeAll: () => void;
  onResetSize: () => void;
  /** Items added by the user (without the hidden ones). Listed above the grid's items */
  actions?: GridHeaderMenuAction[];
  onClose: () => void;
}

export type PinSide = false | 'left' | 'right';

const MENU_WIDTH = 200;
/** Height with only the grid's items */
const MENU_HEIGHT = 238;
/** Height of one added item, plus the separator */
const MENU_ITEM_HEIGHT = 30;
const SEPARATOR_HEIGHT = 9;

/** Pin items (pin left, pin right, unpin; except the current state). Also used by the 📌 menu of the columns tool panel */
export function PinMenuItems({ pinned, onPin, onClose }: { pinned: PinSide; onPin: (side: PinSide) => void; onClose: () => void }) {
  const { messages: m } = useGridLocale();
  const items: [PinSide, string][] = [
    ['left', m.column.pinLeft],
    ['right', m.column.pinRight],
    [false, m.column.unpin],
  ];
  return (
    <>
      {items
        .filter(([side]) => side !== pinned)
        .map(([side, label]) => (
          <button
            key={String(side)}
            type="button"
            className="kz-grid-menu-item"
            role="menuitem"
            onClick={() => {
              onPin(side);
              onClose();
            }}
          >
            {label}
          </button>
        ))}
    </>
  );
}

/** Header context menu (items added by the user; pin left, pin right, unpin; set column width, autosize, reset width; autosize all columns) */
export function ColumnHeaderMenu({
  x,
  y,
  title,
  width,
  pinned,
  onPin,
  onWidthChange,
  onAutoSize,
  onAutoSizeAll,
  onResetSize,
  columnId,
  actions = [],
  onClose,
}: ColumnHeaderMenuProps) {
  const portalStyle = usePortalStyle();
  const { messages: m } = useGridLocale();
  const root = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState(String(Math.round(width)));
  const parsed = /^\d+$/.test(draft.trim()) && Number(draft) > 0 ? Number(draft) : undefined;

  useDismiss(onClose, [root]);
  const height = MENU_HEIGHT + (actions.length ? actions.length * MENU_ITEM_HEIGHT + SEPARATOR_HEIGHT : 0);

  const apply = () => {
    if (parsed === undefined) return;
    onWidthChange(parsed);
    onClose();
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
        width: MENU_WIDTH,
      }}
      onContextMenu={e => e.preventDefault()}
    >
      <div className="kz-grid-menu-title">{title}</div>
      {actions.map(a => (
        <button
          key={a.id}
          type="button"
          role="menuitem"
          className={`kz-grid-menu-item kz-grid-menu-action${a.danger ? ' kz-grid-menu-item-danger' : ''}`}
          disabled={a.disabled?.(columnId)}
          // Called after closing (same as the row action menu)
          onClick={() => {
            onClose();
            a.onClick(columnId);
          }}
        >
          <span className="kz-grid-menu-action-icon" aria-hidden="true">
            {a.icon}
          </span>
          <span className="kz-grid-menu-action-label">{a.label}</span>
        </button>
      ))}
      {actions.length > 0 && <div className="kz-grid-menu-separator" role="separator" />}
      {pinned !== undefined && <PinMenuItems pinned={pinned} onPin={onPin} onClose={onClose} />}
      <label className="kz-grid-menu-width">
        {m.column.width}
        <input
          type="text"
          inputMode="numeric"
          autoFocus
          className="kz-grid-filter-input"
          aria-invalid={parsed === undefined}
          value={draft}
          onFocus={e => e.currentTarget.select()}
          onChange={e => setDraft(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' && !isComposingKey(e)) {
              e.preventDefault();
              apply();
            }
          }}
        />
        {m.column.widthUnit}
        <button type="button" className="kz-grid-menu-apply" disabled={parsed === undefined} onClick={apply}>
          {m.column.apply}
        </button>
      </label>
      <button
        type="button"
        className="kz-grid-menu-item"
        role="menuitem"
        onClick={() => {
          onAutoSize();
          onClose();
        }}
      >
        {m.column.autoSize}
      </button>
      <button
        type="button"
        className="kz-grid-menu-item"
        role="menuitem"
        onClick={() => {
          onResetSize();
          onClose();
        }}
      >
        {m.column.resetSize}
      </button>
      <button
        type="button"
        className="kz-grid-menu-item kz-grid-menu-item-separated"
        role="menuitem"
        onClick={() => {
          onAutoSizeAll();
          onClose();
        }}
      >
        {m.column.autoSizeAll}
      </button>
    </div>,
    document.body,
  );
}
