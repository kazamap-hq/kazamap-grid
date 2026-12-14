import type { FilterFn, Row } from '@tanstack/react-table';

/** A row holding a single value, for passing to a filter function */
export const rowOf = (value: unknown) => ({ getValue: () => value }) as unknown as Row<any>;

/** Calls a FilterFn with just a value */
export const passes = (filter: FilterFn<any>, value: unknown, filterValue: unknown) => filter(rowOf(value), 'col', filterValue, () => {});
