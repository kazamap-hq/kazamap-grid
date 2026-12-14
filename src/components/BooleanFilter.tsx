import type { Column } from '@tanstack/react-table';
import type { KazamapColumnDef } from '../types';
import { BLANK_OPTION } from '../core/distinct';
import { useGridLocale } from '../core/locales';
import { booleanLabelsOf, type BooleanFilterValue } from '../core/boolean';

export interface BooleanFilterProps<TData> {
  column: Column<TData, unknown>;
  /** Accessible name of the input and buttons */
  label?: string;
}

/** Boolean floating filter: (All) / true / false / [Blank] */
export function BooleanFilter<TData>({ column, label }: BooleanFilterProps<TData>) {
  const { messages: m } = useGridLocale();
  const labels = booleanLabelsOf(column.columnDef as KazamapColumnDef<TData>, m);
  const current = column.getFilterValue() as BooleanFilterValue | undefined;
  return (
    <select
      className="kz-grid-filter-input"
      aria-label={label}
      value={current === undefined ? '' : String(current)}
      onChange={e => {
        const v = e.target.value;
        column.setFilterValue(v === '' ? undefined : v === BLANK_OPTION ? BLANK_OPTION : v === 'true');
      }}
    >
      <option value="">{m.filter.all}</option>
      <option value="true">{labels.true}</option>
      <option value="false">{labels.false}</option>
      <option value={BLANK_OPTION}>{m.filter.blank}</option>
    </select>
  );
}
