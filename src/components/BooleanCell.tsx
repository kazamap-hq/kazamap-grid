import type { CellRenderContext } from '../types';
import { nextBoolean, readBoolean, writeBoolean } from '../core/boolean';

const stop = (e: React.SyntheticEvent) => e.stopPropagation();

/**
 * Boolean cell: ✓ / empty (NULL stays NULL). When editable, a checkbox that toggles on click
 * (when nullable it cycles NULL → true → false → NULL, NULL shown as indeterminate). Double-click still opens the select editor
 */
export function BooleanCell({ value: raw, column, editable, commitValue }: CellRenderContext<any>) {
  // Read with the column's booleanValues (1 / 0, etc.)
  const value = readBoolean(raw, column);
  const isNull = value === null;
  if (!editable) {
    if (isNull) return <span className="kz-grid-null">NULL</span>;
    return value === true ? <span className="kz-grid-boolean-true">✓</span> : null;
  }
  return (
    <span className="kz-grid-boolean">
      <input
        type="checkbox"
        className="kz-grid-select-checkbox"
        aria-label={typeof column.header === 'string' ? column.header : undefined}
        // With the keyboard, focus the cell and press Space to toggle
        tabIndex={-1}
        checked={value === true}
        ref={el => {
          if (el) el.indeterminate = isNull;
        }}
        // Not a row click (selection, onRowClick) or double-click (editor)
        onClick={e => {
          e.stopPropagation();
          commitValue(writeBoolean(nextBoolean(value, Boolean(column.nullable)), column));
        }}
        onChange={() => {}}
        onDoubleClick={stop}
      />
      {isNull && <span className="kz-grid-null">NULL</span>}
    </span>
  );
}
