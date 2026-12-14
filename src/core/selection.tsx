import type { RefObject } from 'react';
import type { RowSelectionState, Table } from '@tanstack/react-table';
import type { KazamapColumnDef } from '../types';
import { useGridLocale } from './locales';
import { SELECT_COLUMN_ID } from './system_columns';

export { SELECT_COLUMN_ID };

export interface SelectionActions {
  /** State of the header checkbox (with a dataSource, where unloaded rows mean it cannot be derived from local rows). Without it, derived from the filtered rows */
  headerState?: 'all' | 'some' | 'none';
  /** With shift, sets the range (in the current order) from the last clicked row to the same state as the clicked row */
  toggleRow: (rowId: string, shift: boolean) => void;
  /** Mouse down on a checkbox (without Shift). Moving to other rows before release sets the rows from the pressed one to the current one to the pressed row's state (dragTo) */
  startDrag: (rowId: string) => void;
  /** Called when the drag reaches this row */
  dragTo: (rowId: string) => void;
  /** Whether this click ends a drag (so releasing back on the pressed row does not toggle it again) */
  isDragClick: () => boolean;
  /** Selects all filtered rows (or deselects them if all are selected). Selection of rows outside the filter is kept. With a dataSource, toggles "all rows matching the filter" */
  toggleAllFiltered: () => void;
}

export const toSelectionState = (ids: string[]): RowSelectionState => Object.fromEntries(ids.map(id => [id, true]));

export const selectedIdsOf = (state: RowSelectionState): string[] => Object.keys(state).filter(id => state[id]);

/** Selection state of the filtered rows (for the header checkbox) */
export const filteredSelection = <TData,>(table: Table<TData>): 'all' | 'some' | 'none' => {
  // Called on every header render, so iterate the selected ids rather than all rows
  const { rows, rowsById } = table.getFilteredRowModel();
  const { rowSelection } = table.getState();
  let n = 0;
  for (const id in rowSelection) if (rowSelection[id] && rowsById[id]) n++;
  return n === 0 ? 'none' : n === rows.length ? 'all' : 'some';
};

const stop = (e: React.SyntheticEvent) => e.stopPropagation();

/** The selection checkbox column. Clicks are handled by `actions` (a ref updated on every render) */
export const selectColumn = <TData,>(actions: RefObject<SelectionActions | null>): KazamapColumnDef<TData> => ({
  id: SELECT_COLUMN_ID,
  size: 36,
  enableSorting: false,
  enableColumnFilter: false,
  enableResizing: false,
  enableHiding: false,
  enablePinning: false,
  floatingFilter: false,
  hideInToolPanel: true,
  cellStyle: { padding: 0, textAlign: 'center', textOverflow: 'clip' },
  headerStyle: { padding: 0, textAlign: 'center' },
  // flexRender renders this as a component, so hooks (useGridLocale) can be used
  header: function SelectAllHeader({ table }) {
    const state = actions.current?.headerState ?? filteredSelection(table);
    const { messages: m } = useGridLocale();
    return (
      <input
        type="checkbox"
        className="kz-grid-select-checkbox"
        aria-label={m.selection.selectAll}
        checked={state === 'all'}
        ref={el => {
          if (el) el.indeterminate = state === 'some';
        }}
        onClick={stop}
        onChange={() => actions.current?.toggleAllFiltered()}
      />
    );
  },
  cell: function SelectRowCell({ row }) {
    const { messages: m } = useGridLocale();
    return (
      <input
        type="checkbox"
        className="kz-grid-select-checkbox"
        aria-label={m.selection.selectRow}
        // With the keyboard, focus the cell and press Space
        tabIndex={-1}
        checked={row.getIsSelected()}
        // change has no shiftKey, so handle click. Not treated as a row click (onRowClick)
        onClick={e => {
          e.stopPropagation();
          if (actions.current?.isDragClick()) return;
          actions.current?.toggleRow(row.id, e.shiftKey);
        }}
        onChange={() => {}}
        // Prevent Shift+click from selecting text. Without Shift, dragging to other rows selects a range
        onMouseDown={e => {
          if (e.shiftKey) e.preventDefault();
          else if (e.button === 0) actions.current?.startDrag(row.id);
        }}
        onDoubleClick={stop}
      />
    );
  },
});
