import type { CSSProperties } from 'react';
import type { Column } from '@tanstack/react-table';

const NOT_PINNED = { className: '', style: {} as CSSProperties };

/**
 * The class and sticky offset for cells of a pinned column (th, td, and the filter row).
 * A column group header is aligned to the edge of its visible leaf columns
 */
export const pinnedCellProps = <TData>(column: Column<TData, unknown>): { className: string; style: CSSProperties } => {
  const side = column.getIsPinned();
  if (!side) return NOT_PINNED;
  const leaves = column.columns.length ? column.getLeafColumns().filter(c => c.getIsVisible()) : [column];
  const first = leaves[0];
  const last = leaves[leaves.length - 1];
  if (!first) return NOT_PINNED;
  if (side === 'left') {
    const edge = last.getIsLastColumn('left') ? ' kz-grid-pinned-left-last' : '';
    return { className: `kz-grid-pinned kz-grid-pinned-left${edge}`, style: { left: first.getStart('left') } };
  }
  const edge = first.getIsFirstColumn('right') ? ' kz-grid-pinned-right-first' : '';
  return { className: `kz-grid-pinned kz-grid-pinned-right${edge}`, style: { right: last.getAfter('right') } };
};
