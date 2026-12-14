import { memo, type CSSProperties, type ComponentType, type MouseEvent, type RefObject } from 'react';
import { flexRender, type Row } from '@tanstack/react-table';
import type { CellEditorProps, EditBuffer, GeometryFocusEvent, KazamapColumnDef } from '../types';
import { useGridLocale } from '../core/locales';
import { hasUserCell, type CellHandler } from '../core/plugins';
import { isSystemColumn } from '../core/system_columns';
import { CellEditor } from './CellEditor';

/** Actions from a row to the grid. Passed through a ref the grid replaces on every render (so inline callbacks from the user don't re-render rows) */
export interface GridRowApi<TData> {
  selectByClick: (row: Row<TData>, e: MouseEvent) => void;
  onRowClick?: (original: TData) => void;
  onRowHover?: (original: TData | null, rowId: string | null) => void;
  onGeometryFocus?: (e: GeometryFocusEvent<TData>) => void;
  /** Move focus to the scroll viewport (which holds focus for keyboard navigation) */
  focusViewport: () => void;
  /** Whether the row has any actions to show (row context menu) */
  hasRowMenu: (original: TData) => boolean;
  openRowMenu: (rowId: string, x: number, y: number) => void;
  /** Mouse down on a cell (moves focus; with selectionMode: 'cell', starts a range or extends it with Shift+click) */
  cellMouseDown: (rowId: string, colId: string, e: MouseEvent) => void;
  /** Whether this click comes right after selecting a range by dragging over cells (not treated as a row click) */
  isCellDragClick: () => boolean;
  /** Cell hover (onCellHover). For leave, the element the pointer moved to */
  cellHover: (rowId: string, colId: string, original: TData) => void;
  cellLeave: (related: EventTarget | null) => void;
  startEdit: (rowId: string, colId: string) => void;
  commitEdit: (rowId: string, colId: string, value: unknown) => void;
  editorProps: (row: Row<TData>, colId: string, colDef: KazamapColumnDef<TData>) => CellEditorProps<TData>;
}

/** Settings shared by all rows. Recreated only when its contents change (a change re-renders every row) */
export interface GridRowConfig<TData> {
  api: RefObject<GridRowApi<TData>>;
  handlers: Map<string, CellHandler>;
  canEdit: (colDef: KazamapColumnDef<TData>, colId: string, original: TData) => boolean;
  isEntity: boolean;
  selectionMode: 'single' | 'multiple' | false;
  selectOnRowClick: boolean;
  keyboardNavigation: boolean;
  cellRole: 'gridcell' | 'cell';
  /** Row height measurement for virtual scrolling in entity mode */
  measureRow: ((node: HTMLTableRowElement | null) => void) | undefined;
  headerRowCount: number;
  /** Column id → aria-colindex (1-based). Recreated when column visibility, order or pinning changes */
  colIndexOf: Map<string, number>;
  /** Column id → pinned column class and sticky position. Recreated when a pinned column's width changes */
  pinnedOf: Map<string, { className: string; style: CSSProperties }>;
  cellDomId: (rowIndex: number, colId: string) => string;
  /** Whether onGeometryFocus is given */
  canFocusGeometry: boolean;
  /** Whether onCellHover is given */
  canHoverCell: boolean;
  /** selectionMode: 'cell' (aria-selected on cells in the range) */
  cellMode: boolean;
}

export interface GridRowProps<TData> {
  row: Row<TData>;
  /** The original row passed in `data` (before pending edits are applied) */
  original: TData;
  /** Position of the row in the current order (sorting can move it while `row` stays the same) */
  rowIndex: number;
  /** Virtual scroll index (undefined without virtual scrolling) */
  virtualIndex: number | undefined;
  isSelected: boolean;
  isHovered: boolean;
  /** Column id of the focused cell, if it is in this row */
  activeColId: string | null;
  /** Column id of the cell being edited, if it is in this row */
  editingColId: string | null;
  /** Column ids of the range (left to right) if this row is in the cell range. The same array for every row in the range */
  rangeColIds: readonly string[] | null;
  /** Whether this is the first or last row of the range (for the outer border) */
  rangeTop: boolean;
  rangeBottom: boolean;
  /** Pending edits of this row (setCell recreates only the rows it changed) */
  rowEdits: EditBuffer[string] | undefined;
  /** Result of getRowClassName */
  className: string;
  /** Key that changes when the contents of the row actions column (hidden, disabled, label) change, to re-render */
  actionsKey: string;
  config: GridRowConfig<TData>;
}

function GridRowInner<TData>({
  row,
  original,
  rowIndex,
  virtualIndex,
  isSelected,
  isHovered,
  activeColId,
  editingColId,
  rangeColIds,
  rangeTop,
  rangeBottom,
  rowEdits,
  className,
  config,
}: GridRowProps<TData>) {
  const {
    api,
    handlers,
    canEdit,
    isEntity,
    selectionMode,
    selectOnRowClick,
    keyboardNavigation,
    cellRole,
    measureRow,
    headerRowCount,
    colIndexOf,
    pinnedOf,
    cellDomId,
    canFocusGeometry,
    canHoverCell,
    cellMode,
  } = config;
  const { messages: m } = useGridLocale();

  return (
    <tr
      ref={measureRow}
      data-index={virtualIndex}
      data-row-id={row.id}
      role="row"
      aria-rowindex={headerRowCount + rowIndex + 1}
      aria-selected={selectionMode !== false ? isSelected : undefined}
      className={`kz-grid-row ${isSelected ? 'kz-grid-row-selected' : ''} ${isHovered ? 'kz-grid-row-hovered' : ''} ${activeColId !== null ? 'kz-grid-row-active' : ''} ${className}`}
      onClick={e => {
        if (api.current.isCellDragClick()) return;
        api.current.selectByClick(row, e);
        api.current.onRowClick?.(original);
      }}
      // Keep Shift+click range selection from selecting text (this also stops focus moving, so focus the viewport instead)
      onMouseDown={
        selectionMode === 'multiple' && selectOnRowClick
          ? e => {
              if (!e.shiftKey || (e.target as HTMLElement).closest('input, textarea, select, button')) return;
              e.preventDefault();
              if (keyboardNavigation) api.current.focusViewport();
            }
          : undefined
      }
      onContextMenu={e => {
        // Row actions menu. Over an input (an editor; portaled ones also reach the tr in React) the browser menu stays
        const target = e.target as HTMLElement;
        if (!e.currentTarget.contains(target) || target.closest('input, textarea, select, [contenteditable="true"]')) return;
        if (!api.current.hasRowMenu(original)) return;
        e.preventDefault();
        api.current.openRowMenu(row.id, e.clientX, e.clientY);
      }}
      onMouseEnter={() => api.current.onRowHover?.(original, row.id)}
      onMouseLeave={() => api.current.onRowHover?.(null, null)}
    >
      {row.getVisibleCells().map(cell => {
        const colDef = cell.column.columnDef as KazamapColumnDef<TData>;
        const colId = cell.column.id;
        const handler = colDef.dataType ? handlers.get(colDef.dataType) : undefined;
        const isDirty = Boolean(rowEdits?.[colId]);
        const isEditing = editingColId === colId;
        const inCellEditor = isEditing && (handler?.editorPlacement ?? 'cell') === 'cell';
        const editable = canEdit(colDef, colId, original);
        const startEdit = () => {
          if (editable) api.current.startEdit(row.id, colId);
        };
        const commitValue = (value: unknown) => {
          if (editable) api.current.commitEdit(row.id, colId, value);
        };
        const renderDefault = () => flexRender(cell.column.columnDef.cell, cell.getContext());
        // Two-line layout in entity mode (first line is the normal cell, second is `secondary`)
        const secondary = isEntity && colDef.secondary ? colDef.secondary(original) : undefined;
        const Editor: ComponentType<CellEditorProps<TData>> = handler?.editor ?? CellEditor;
        const pinned = pinnedOf.get(colId);
        const value = cell.getValue();
        const isNull = value === null || value === undefined;
        const isActive = activeColId === colId;
        const inRange = rangeColIds !== null && rangeColIds.includes(colId);
        const rangeClass = inRange
          ? ` kz-grid-cell-range${rangeTop ? ' kz-grid-cell-range-top' : ''}${rangeBottom ? ' kz-grid-cell-range-bottom' : ''}${rangeColIds[0] === colId ? ' kz-grid-cell-range-left' : ''}${rangeColIds[rangeColIds.length - 1] === colId ? ' kz-grid-cell-range-right' : ''}`
          : '';
        const isSystem = isSystemColumn(colId);
        // Zoom the map to this geometry (double click on a non-editable cell, and the button beside the cell)
        const focusGeometry =
          canFocusGeometry && colDef.dataType === 'geometry' && !isNull ? () => api.current.onGeometryFocus?.({ value, rowId: row.id, columnId: colId, row: original }) : undefined;

        return (
          <td
            key={cell.id}
            data-column-id={colId}
            role={cellRole}
            aria-colindex={colIndexOf.get(colId)}
            id={isActive ? cellDomId(rowIndex, colId) : undefined}
            className={`kz-grid-td ${pinned?.className ?? ''} ${isDirty ? 'kz-grid-cell-dirty' : ''} ${isEntity && colDef.wrap ? 'kz-grid-td-wrap' : ''} ${isActive ? 'kz-grid-cell-active' : ''}${rangeClass}`}
            aria-selected={cellMode && !isSystem ? inRange || isActive : undefined}
            onMouseDown={keyboardNavigation && !isSystem ? e => api.current.cellMouseDown(row.id, colId, e) : undefined}
            onMouseEnter={canHoverCell && !isSystem ? () => api.current.cellHover(row.id, colId, original) : undefined}
            onMouseLeave={canHoverCell && !isSystem ? e => api.current.cellLeave(e.relatedTarget) : undefined}
            // The cell being edited is raised above its neighbors. Unpinned columns stay below pinned ones (.kz-grid-pinned has z-index 2) so they pass under them when scrolling horizontally
            style={{ ...pinned?.style, ...colDef.cellStyle, ...(inCellEditor && { overflow: 'visible', zIndex: pinned?.className ? 4 : 1 }) }}
            onDoubleClick={e => {
              e.stopPropagation();
              if (editable) startEdit();
              else focusGeometry?.();
            }}
          >
            {(() => {
              // null in value columns is shown as NULL (an empty string or empty array shows nothing, so they can be told apart).
              // If the column defines `cell`, it renders before the plugin's renderCell. Whether null is rendered is the column's renderNull, or else the renderer's (plugin's)
              const userCell = hasUserCell(colDef);
              const renderNull = colDef.renderNull ?? (userCell ? false : handler?.renderNull);
              const content =
                cell.column.accessorFn && !renderNull && isNull ? (
                  <span className="kz-grid-null">NULL</span>
                ) : handler?.renderCell && !userCell ? (
                  handler.renderCell({ value, row: original, column: colDef, columnId: colId, editable, startEdit, commitValue, renderDefault, focusGeometry })
                ) : (
                  renderDefault()
                );
              const body =
                secondary === undefined || secondary === null ? (
                  content
                ) : (
                  <div className="kz-grid-two-line">
                    <div className="kz-grid-two-line-primary">{content}</div>
                    <div className="kz-grid-two-line-secondary">{secondary}</div>
                  </div>
                );
              // While editing, the td is overflow: visible, so the original content goes in a clipping box to keep it from spilling into the column on the right
              return inCellEditor ? <div className="kz-grid-td-content">{body}</div> : body;
            })()}
            {focusGeometry && !isEditing && (
              <button
                type="button"
                className="kz-grid-geom-focus"
                tabIndex={-1}
                title={m.geometry.focus}
                aria-label={m.geometry.focus}
                // Not a row click (selection) or cell double click (edit). Repeated clicks zoom the map in step by step
                onClick={e => {
                  e.stopPropagation();
                  focusGeometry();
                }}
                onDoubleClick={e => e.stopPropagation()}
              >
                ⌖
              </button>
            )}
            {inCellEditor && <Editor {...api.current.editorProps(row, colId, colDef)} />}
          </td>
        );
      })}
    </tr>
  );
}

/**
 * One grid row. Doesn't re-render while its props are the same (moving hover or focus re-renders only the previous and next rows; scrolling only the rows that came into view).
 * No comparison function: props are kept stable and the default shallow comparison does the rest
 */
export const GridRow = memo(GridRowInner) as typeof GridRowInner;
