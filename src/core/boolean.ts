import type { FilterFn } from '@tanstack/react-table';
import type { KazamapColumnDef } from '../types';
import { BLANK_OPTION, isBlank } from './distinct';
import type { GridMessages } from './locales';

/** Filter value of a boolean column: true, false, or blank (BLANK_OPTION) */
export type BooleanFilterValue = boolean | typeof BLANK_OPTION;

type BooleanColumn = Pick<KazamapColumnDef<any>, 'booleanValues'>;

/** Cell value → true / false / null (NULL). A value matching neither of the column's `booleanValues` (default: true / false) gives undefined */
export const readBoolean = (value: unknown, { booleanValues: v }: BooleanColumn): boolean | null | undefined => {
  if (value === null || value === undefined) return null;
  return value === (v ? v.true : true) ? true : value === (v ? v.false : false) ? false : undefined;
};

/** true / false / null → the value to store in the cell (in the column's `booleanValues` form) */
export const writeBoolean = (value: boolean | null, { booleanValues: v }: BooleanColumn): unknown => (value === null || !v ? value : value ? v.true : v.false);

/** Filter for a column with `booleanValues` (the filter value stays true / false) */
export const booleanFilterOf =
  (column: BooleanColumn): FilterFn<any> =>
  (row, columnId, f: BooleanFilterValue) => {
    const v = row.getValue(columnId);
    return f === BLANK_OPTION ? isBlank(v) : readBoolean(v, column) === f;
  };

export const booleanFilter: FilterFn<any> = booleanFilterOf({});

/** The column's `booleanLabels` merged over the locale's labels (messages.boolean) */
export const booleanLabelsOf = (colDef: KazamapColumnDef<any>, m: GridMessages) => ({ ...m.boolean, ...colDef.booleanLabels });

/** The next value when toggled with the checkbox. If nullable, cycles NULL → true → false → NULL */
export const nextBoolean = (value: unknown, nullable: boolean): boolean | null => {
  if (value === true) return false;
  if (value === false) return nullable ? null : true;
  return true;
};
