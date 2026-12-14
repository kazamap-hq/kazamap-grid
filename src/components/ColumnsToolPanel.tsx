import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Table } from '@tanstack/react-table';
import type { KazamapColumnDef } from '../types';
import { formatMessage, useGridLocale } from '../core/locales';
import { useDismiss } from '../core/useDismiss';
import { moveColumns, type DropPosition } from '../core/column_order';
import { PinMenuItems } from './ColumnHeaderMenu';
import { usePortalStyle } from '../core/portal_style';

export interface ColumnsToolPanelProps<TData> {
  table: Table<TData>;
  isOpen: boolean;
  onClose: () => void;
  onSaveDefaults?: () => void;
  setColumnOrder: (order: string[]) => void;
}

const PIN_MENU_WIDTH = 140;
const PIN_MENU_HEIGHT = 70;

export function ColumnsToolPanel<TData>({ table, isOpen, onClose, onSaveDefaults, setColumnOrder }: ColumnsToolPanelProps<TData>) {
  const portalStyle = usePortalStyle();
  const { lang, messages: m } = useGridLocale();
  const [search, setSearch] = useState('');
  // The column being dragged, and the column that shows the insertion line
  const [dragging, setDragging] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ id: string; position: DropPosition } | null>(null);
  // The column just moved (its item is highlighted briefly to show where it went)
  const [moved, setMoved] = useState<string | null>(null);
  // The 📌 menu (pinning moves the item to the start or end of the list, so pick the destination instead of cycling on each click)
  const [pinMenu, setPinMenu] = useState<{ columnId: string; x: number; y: number } | null>(null);
  const pinMenuRef = useRef<HTMLDivElement>(null);
  useDismiss(() => setPinMenu(null), [pinMenuRef]);
  // Announcement after reordering (▲▼ only conveys the visual movement)
  const [announcement, setAnnouncement] = useState('');

  if (!isOpen) return null;

  const leafColumns = table.getAllLeafColumns();
  // Pinned columns first, as in the grid. hideInToolPanel columns (e.g. the row selection checkbox column) are not listed. Reordering does not move them
  const allColumns = [...table.getLeftLeafColumns(), ...table.getCenterLeafColumns(), ...table.getRightLeafColumns()].filter(
    col => !(col.columnDef as KazamapColumnDef<TData>).hideInToolPanel,
  );
  const filteredColumns = allColumns.filter(col => {
    const headerText = typeof col.columnDef.header === 'string' ? col.columnDef.header : col.id;
    return headerText.toLowerCase().includes(search.toLowerCase());
  });

  const visibleCount = allColumns.filter(c => c.getIsVisible()).length;
  // Pinned columns are positioned by pin order, so only unpinned columns can be moved (reordered among unpinned columns)
  const movableColumns = filteredColumns.filter(c => !c.getIsPinned());

  // Moves the column before or after target. Even while filtered by search, moves within the unfiltered order (the current order as resolved by TanStack)
  const moveColumn = (colId: string, targetId: string, position: DropPosition) => {
    const order = leafColumns.map(c => c.id);
    if (colId === targetId || !order.includes(targetId)) return;
    const next = moveColumns(order, [colId], [targetId], position);
    setColumnOrder(next);
    setMoved(colId);
    // Position in the list (pinned columns first, hideInToolPanel columns not counted). Only unpinned columns are moved
    const center = new Set(allColumns.filter(c => !c.getIsPinned()).map(c => c.id));
    const n = allColumns.filter(c => c.getIsPinned() === 'left').length + next.filter(id => center.has(id)).indexOf(colId) + 1;
    const column = allColumns.find(c => c.id === colId);
    const name = column && typeof column.columnDef.header === 'string' ? column.columnDef.header : colId;
    setAnnouncement(formatMessage(m.toolPanel.moved, { name, n }, lang));
  };

  const endDrag = () => {
    setDragging(null);
    setDropTarget(null);
  };

  return (
    <aside className="kz-grid-tool-panel">
      {/* Header */}
      <div className="kz-grid-tool-panel-header">
        <div className="kz-grid-tool-panel-heading">
          <span className="kz-grid-tool-panel-title">{m.toolPanel.title}</span>
          <span className="kz-grid-tool-panel-count">
            {visibleCount}/{allColumns.length}
          </span>
        </div>
        <button type="button" className="kz-grid-tool-panel-close" aria-label={m.toolPanel.close} onClick={onClose}>
          ✕
        </button>
      </div>

      {/* Search Input */}
      <div className="kz-grid-tool-panel-search">
        <input type="text" placeholder={m.toolPanel.search} value={search} onChange={e => setSearch(e.target.value)} className="kz-grid-filter-input" />
      </div>

      {/* Quick Select Actions */}
      <div className="kz-grid-tool-panel-actions">
        <button type="button" onClick={() => table.toggleAllColumnsVisible(true)}>
          {m.toolPanel.showAll}
        </button>
        <span>•</span>
        <button type="button" onClick={() => table.toggleAllColumnsVisible(false)}>
          {m.toolPanel.hideAll}
        </button>
        <span>•</span>
        <button type="button" onClick={() => table.resetColumnVisibility()}>
          {m.toolPanel.reset}
        </button>
      </div>

      {/* Column List */}
      <div
        className="kz-grid-tool-panel-list"
        // Accept the drop anywhere in the list (dropping in a gap between items, the list's empty space or on a pinned column would otherwise
        // make the browser treat it as having no target, animate the drag image back, and not move the column). The destination is where the line is shown
        onDragOver={e => {
          if (!dragging) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
        }}
        onDrop={e => {
          e.preventDefault();
          if (dragging && dropTarget) moveColumn(dragging, dropTarget.id, dropTarget.position);
          endDrag();
        }}
        onDragLeave={e => {
          // Hide the line when leaving the list
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropTarget(null);
        }}
      >
        {filteredColumns.map(col => {
          const title = typeof col.columnDef.header === 'string' ? col.columnDef.header : col.id;
          const pinned = col.getIsPinned();
          const at = movableColumns.indexOf(col);
          const prev = at === -1 ? undefined : movableColumns[at - 1];
          const next = at === -1 ? undefined : movableColumns[at + 1];
          const dropClass = dropTarget?.id === col.id ? ` kz-grid-tool-panel-drop-${dropTarget.position}` : '';

          return (
            <div
              key={col.id}
              className={`kz-grid-tool-panel-item${dragging === col.id ? ' kz-grid-tool-panel-item-dragging' : ''}${moved === col.id ? ' kz-grid-tool-panel-item-moved' : ''}${dropClass}`}
              onAnimationEnd={e => {
                if (e.target === e.currentTarget && moved === col.id) setMoved(null);
              }}
              onDragOver={e => {
                if (!dragging || pinned) return;
                const rect = e.currentTarget.getBoundingClientRect();
                const position: DropPosition = e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
                if (dropTarget?.id !== col.id || dropTarget.position !== position) setDropTarget({ id: col.id, position });
              }}
            >
              {/* Only the handle is draggable (avoids conflicts with the checkbox and text selection). The drag image is the whole row */}
              <span
                className={`kz-grid-tool-panel-handle${pinned ? ' kz-grid-tool-panel-handle-disabled' : ''}`}
                draggable={!pinned}
                title={m.toolPanel.dragToReorder}
                aria-hidden
                onDragStart={e => {
                  e.dataTransfer.effectAllowed = 'move';
                  // Firefox does not start a drag without setData
                  e.dataTransfer.setData('text/plain', col.id);
                  const item = e.currentTarget.parentElement;
                  if (item) e.dataTransfer.setDragImage(item, 12, item.offsetHeight / 2);
                  setDragging(col.id);
                }}
                onDragEnd={endDrag}
              >
                ≡
              </span>

              <label className="kz-grid-tool-panel-label">
                <input type="checkbox" checked={col.getIsVisible()} onChange={col.getToggleVisibilityHandler()} />
                <span>{title}</span>
              </label>

              <div className="kz-grid-tool-panel-buttons">
                {col.getCanPin() && (
                  <button
                    type="button"
                    className="kz-grid-tool-panel-pin"
                    title={pinned === 'left' ? m.column.pinLeft : pinned === 'right' ? m.column.pinRight : `${m.column.pinLeft} / ${m.column.pinRight}`}
                    aria-haspopup="menu"
                    aria-pressed={Boolean(pinned)}
                    onClick={e => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      setPinMenu({ columnId: col.id, x: rect.right - PIN_MENU_WIDTH, y: rect.bottom + 2 });
                    }}
                  >
                    {/* Arrow showing the pinned side */}
                    {pinned === 'left' && '◂'}📌{pinned === 'right' && '▸'}
                  </button>
                )}
                {/* Kept so columns can be reordered with keyboard and touch. While searching, swaps with the visible neighbor */}
                <button type="button" title={m.toolPanel.moveUp} disabled={!prev} onClick={() => prev && moveColumn(col.id, prev.id, 'before')}>
                  ▲
                </button>
                <button type="button" title={m.toolPanel.moveDown} disabled={!next} onClick={() => next && moveColumn(col.id, next.id, 'after')}>
                  ▼
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {pinMenu &&
        (() => {
          const column = table.getColumn(pinMenu.columnId);
          if (!column) return null;
          return createPortal(
            <div
              ref={pinMenuRef}
              className="kz-grid-menu"
              role="menu"
              style={{ ...portalStyle, left: Math.max(8, pinMenu.x), top: Math.min(pinMenu.y, window.innerHeight - PIN_MENU_HEIGHT - 8), width: PIN_MENU_WIDTH }}
            >
              <PinMenuItems pinned={column.getIsPinned()} onPin={side => column.pin(side)} onClose={() => setPinMenu(null)} />
            </div>,
            document.body,
          );
        })()}

      {/* For screen readers. Creating it only when shown may leave the first message unread, so it always exists and only the text changes */}
      <div className="kz-grid-visually-hidden" role="status">
        {announcement}
      </div>

      {/* Footer / Save Action */}
      {onSaveDefaults && (
        <div className="kz-grid-tool-panel-footer">
          <button type="button" className="kz-grid-tool-panel-save" onClick={onSaveDefaults}>
            {m.toolbar.saveDefaults}
          </button>
        </div>
      )}
    </aside>
  );
}
