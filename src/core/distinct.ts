import type { FilterFn } from '@tanstack/react-table';
import type { FloatingFilterConfig, KazamapColumnDef } from '../types';
import { getPath } from './edit_buffer';

// Filters that pick from the values in the data. The filter value is an array of picked values (null means blank:
// null, an empty string, or an empty array), or for string columns a substring match on typed text ({ contains })

export const filterConfigOf = (colDef: KazamapColumnDef<any>): FloatingFilterConfig => (typeof colDef.floatingFilter === 'object' ? colDef.floatingFilter : {});

/** Whether to show the floating filter (hidden with floatingFilter: false or { enabled: false }) */
export const isFloatingFilterEnabled = (colDef: KazamapColumnDef<any>): boolean => colDef.floatingFilter !== false && filterConfigOf(colDef).enabled !== false;

/** Operators that filter by typed text (a string column then gets a text input instead of a value list) */
const isTextOperator = (op: FloatingFilterConfig['operator']) => op === 'contains' || op === 'equals';

export const isDistinctFilter = (colDef: KazamapColumnDef<any>): boolean => {
  const config = filterConfigOf(colDef);
  if (config.distinct || (config.operator === 'in' && colDef.dataType !== 'geometry') || colDef.dataType === 'list') return true;
  if (colDef.dataType === 'string') return !isTextOperator(config.operator);
  return (colDef.dataType === 'enum' || colDef.dataType === 'badge') && !(config.options ?? colDef.options)?.length;
};

/** Whether typed text can be used as a filter (string columns without disableFree on the column or the filter) */
export const allowsFree = (colDef: KazamapColumnDef<any>): boolean => colDef.dataType === 'string' && !colDef.disableFree && !filterConfigOf(colDef).disableFree;

export interface ContainsFilterValue {
  contains: string;
}

export const isContains = (v: unknown): v is ContainsFilterValue =>
  typeof v === 'object' && v !== null && !Array.isArray(v) && typeof (v as ContainsFilterValue).contains === 'string';

/**
 * Values unchecked from "all" in the value list (everything except these; null means blank). Lets columns that fetch
 * their list (loadDistinctValues) express "all except" even when the grid does not know every value (while searching,
 * or when the list is truncated at its limit). Never an empty array (back to all gives undefined)
 */
export interface ExcludeFilterValue {
  exclude: unknown[];
}

export const isExclude = (v: unknown): v is ExcludeFilterValue => typeof v === 'object' && v !== null && !Array.isArray(v) && Array.isArray((v as ExcludeFilterValue).exclude);

/** dataTypes that get a type-specific input (FloatingFilterRow) instead of a text input */
const TYPED_INPUTS = new Set(['number', 'date', 'boolean', 'geometry']);

/** Blank: null, undefined, an empty string, or an empty array */
export const isBlank = (v: unknown) => v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0);

/** Value for blank in single-choice filters (enum, geometry type) */
export const BLANK_OPTION = '__kz_blank__';

const blankToNull = (v: unknown) => (isBlank(v) ? null : v);

/** Unique values of one row (for a list, its distinct items; [null] if empty) */
export const uniqueValuesOf = (value: unknown, isList: boolean): unknown[] => {
  if (!isList) return [blankToNull(value)];
  if (!Array.isArray(value) || value.length === 0) return [null];
  return [...new Set(value.map(blankToNull))];
};

/** An empty array means nothing is picked (no rows pass). The filter is removed only for undefined */
const autoRemove = (v: unknown) => v === undefined;

export const inValuesFilter: FilterFn<any> = (row, columnId, f: unknown[] | ContainsFilterValue | ExcludeFilterValue) => {
  const v = row.getValue(columnId);
  if (isContains(f)) return !isBlank(v) && String(v).toLowerCase().includes(f.contains.toLowerCase());
  if (isExclude(f)) return !f.exclude.includes(blankToNull(v));
  return f.includes(blankToNull(v));
};
inValuesFilter.autoRemove = autoRemove;

export const listAnyFilter: FilterFn<any> = (row, columnId, selected: unknown[]) => {
  const values = uniqueValuesOf(row.getValue(columnId), true);
  return selected.some(v => values.includes(v));
};
listAnyFilter.autoRemove = autoRemove;

export const listAllFilter: FilterFn<any> = (row, columnId, selected: unknown[]) => {
  const values = uniqueValuesOf(row.getValue(columnId), true);
  return selected.every(v => values.includes(v));
};
listAllFilter.autoRemove = autoRemove;

/** Single choice for enum / badge (exact match; BLANK_OPTION matches blanks) */
export const selectFilter: FilterFn<any> = (row, columnId, filterValue: string) => {
  const v = row.getValue(columnId);
  return filterValue === BLANK_OPTION ? isBlank(v) : v === filterValue;
};

/** Adds a filterFn (unless the column has one) to choice-filter columns, and getUniqueValues for distinct ones */
export const withChoiceFilters = <TData>(colDef: KazamapColumnDef<TData, any>): KazamapColumnDef<TData, any> => {
  if (!isDistinctFilter(colDef)) {
    if (colDef.filterFn) return colDef;
    const isSelect = colDef.dataType === 'enum' || colDef.dataType === 'badge';
    if (isSelect) return { ...colDef, filterFn: selectFilter };
    // Text input columns (TextFilter) with an operator set. Case-insensitive
    const op = filterConfigOf(colDef).operator;
    if (isTextOperator(op) && !TYPED_INPUTS.has(colDef.dataType ?? '')) return { ...colDef, filterFn: op === 'equals' ? 'equalsString' : 'includesString' };
    return colDef;
  }
  const isList = colDef.dataType === 'list';
  const def = colDef as { accessorKey?: unknown; accessorFn?: (row: TData, index: number) => unknown };
  const valueOf = def.accessorFn ?? (typeof def.accessorKey === 'string' ? (row: TData) => getPath(row, def.accessorKey as string) : undefined);
  const filterFn = isList ? (filterConfigOf(colDef).match === 'all' ? listAllFilter : listAnyFilter) : inValuesFilter;
  return {
    ...colDef,
    filterFn: colDef.filterFn ?? filterFn,
    ...(valueOf && !colDef.getUniqueValues ? { getUniqueValues: (row: TData, i: number) => uniqueValuesOf(valueOf(row, i), isList) } : {}),
  } as KazamapColumnDef<TData, any>;
};

/** `blankLabel` is the locale's label for blank */
export const labelOf = (v: unknown, blankLabel: string) => (v === null ? blankLabel : String(v));

/** Blanks first, numbers in numeric order, others in string order (the collator follows the locale's language) */
export const compareValues = (a: unknown, b: unknown, collator: Intl.Collator) => {
  if (a === null || b === null) return a === null ? (b === null ? 0 : -1) : 1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return collator.compare(String(a), String(b));
};
