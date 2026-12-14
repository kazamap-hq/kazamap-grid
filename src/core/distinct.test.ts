import { describe, expect, it } from 'vitest';
import type { KazamapColumnDef } from '../types';
import { passes } from '../test/fake_row';
import {
  BLANK_OPTION,
  allowsFree,
  compareValues,
  inValuesFilter,
  isBlank,
  isContains,
  isDistinctFilter,
  isFloatingFilterEnabled,
  labelOf,
  listAllFilter,
  listAnyFilter,
  selectFilter,
  uniqueValuesOf,
  withChoiceFilters,
} from './distinct';

type Row = Record<string, unknown>;
const col = (def: Partial<KazamapColumnDef<Row>> & { accessorKey?: string }) => ({ header: 'x', ...def }) as KazamapColumnDef<Row>;

describe('isBlank', () => {
  it('null, undefined, empty strings, and empty arrays are blank (0 and false are not)', () => {
    for (const v of [null, undefined, '', []]) expect(isBlank(v)).toBe(true);
    for (const v of [0, false, ' ', [null]]) expect(isBlank(v)).toBe(false);
  });
});

describe('uniqueValuesOf', () => {
  it('one value for non-list columns (blank becomes null)', () => {
    expect(uniqueValuesOf('a', false)).toEqual(['a']);
    expect(uniqueValuesOf('', false)).toEqual([null]);
  });

  it('distinct items for a list; [null] if empty or not an array', () => {
    expect(uniqueValuesOf(['a', 'b', 'a', ''], true)).toEqual(['a', 'b', null]);
    expect(uniqueValuesOf([], true)).toEqual([null]);
    expect(uniqueValuesOf(null, true)).toEqual([null]);
  });
});

describe('inValuesFilter', () => {
  it('matches any picked value (null matches blank rows)', () => {
    expect(passes(inValuesFilter, 'a', ['a', 'b'])).toBe(true);
    expect(passes(inValuesFilter, 'c', ['a', 'b'])).toBe(false);
    expect(passes(inValuesFilter, '', [null])).toBe(true);
    expect(passes(inValuesFilter, null, ['a'])).toBe(false);
  });

  it('an empty array passes nothing; removed only for undefined', () => {
    expect(passes(inValuesFilter, 'a', [])).toBe(false);
    expect(inValuesFilter.autoRemove!([])).toBe(false);
    expect(inValuesFilter.autoRemove!(undefined)).toBe(true);
  });

  it('{ exclude } passes everything except the excluded values (null means blank rows)', () => {
    expect(passes(inValuesFilter, 'a', { exclude: ['b'] })).toBe(true);
    expect(passes(inValuesFilter, 'b', { exclude: ['b'] })).toBe(false);
    expect(passes(inValuesFilter, '', { exclude: [null] })).toBe(false);
    expect(passes(inValuesFilter, null, { exclude: ['b'] })).toBe(true);
  });

  it('{ contains } is a case-insensitive substring match (blank rows do not pass)', () => {
    expect(passes(inValuesFilter, 'Yoyogi Park', { contains: 'park' })).toBe(true);
    expect(passes(inValuesFilter, 'Yoyogi', { contains: 'park' })).toBe(false);
    expect(passes(inValuesFilter, null, { contains: '' })).toBe(false);
    expect(isContains({ contains: 'a' })).toBe(true);
    expect(isContains(['a'])).toBe(false);
  });
});

describe('listAnyFilter / listAllFilter', () => {
  it('any contains one of them, all contains every one', () => {
    expect(passes(listAnyFilter, ['a', 'b'], ['b', 'c'])).toBe(true);
    expect(passes(listAnyFilter, ['a'], ['b', 'c'])).toBe(false);
    expect(passes(listAllFilter, ['a', 'b', 'c'], ['b', 'c'])).toBe(true);
    expect(passes(listAllFilter, ['a', 'b'], ['b', 'c'])).toBe(false);
  });

  it('null matches an empty list', () => {
    expect(passes(listAnyFilter, [], [null])).toBe(true);
    expect(passes(listAnyFilter, ['a'], [null])).toBe(false);
    expect(passes(listAllFilter, [], [null, 'a'])).toBe(false);
  });
});

describe('selectFilter', () => {
  it('exact match; BLANK_OPTION matches blanks', () => {
    expect(passes(selectFilter, 'active', 'active')).toBe(true);
    expect(passes(selectFilter, 'active', 'act')).toBe(false);
    expect(passes(selectFilter, null, BLANK_OPTION)).toBe(true);
    expect(passes(selectFilter, 'active', BLANK_OPTION)).toBe(false);
  });
});

describe('isFloatingFilterEnabled / isDistinctFilter / allowsFree', () => {
  it('hides the input with floatingFilter: false or { enabled: false }', () => {
    expect(isFloatingFilterEnabled(col({}))).toBe(true);
    expect(isFloatingFilterEnabled(col({ floatingFilter: false }))).toBe(false);
    expect(isFloatingFilterEnabled(col({ floatingFilter: { enabled: false } }))).toBe(false);
  });

  it('string uses a value list, or a text input with operator contains / equals', () => {
    expect(isDistinctFilter(col({ dataType: 'string' }))).toBe(true);
    expect(isDistinctFilter(col({ dataType: 'string', floatingFilter: { operator: 'contains' } }))).toBe(false);
    expect(isDistinctFilter(col({ dataType: 'string', floatingFilter: { operator: 'equals' } }))).toBe(false);
  });

  it('list always uses a value list; enum / badge only without options', () => {
    expect(isDistinctFilter(col({ dataType: 'list' }))).toBe(true);
    expect(isDistinctFilter(col({ dataType: 'badge' }))).toBe(true);
    expect(isDistinctFilter(col({ dataType: 'badge', options: ['a'] }))).toBe(false);
    expect(isDistinctFilter(col({ dataType: 'enum', floatingFilter: { options: ['a'] } }))).toBe(false);
  });

  it('distinct: true and operator: in give a value list (except in on geometry)', () => {
    expect(isDistinctFilter(col({ dataType: 'number' }))).toBe(false);
    expect(isDistinctFilter(col({ dataType: 'number', floatingFilter: { distinct: true } }))).toBe(true);
    expect(isDistinctFilter(col({ dataType: 'number', floatingFilter: { operator: 'in' } }))).toBe(true);
    expect(isDistinctFilter(col({ dataType: 'geometry', floatingFilter: { operator: 'in' } }))).toBe(false);
  });

  it('free text is allowed for string columns without disableFree', () => {
    expect(allowsFree(col({ dataType: 'string' }))).toBe(true);
    expect(allowsFree(col({ dataType: 'string', disableFree: true }))).toBe(false);
    expect(allowsFree(col({ dataType: 'string', floatingFilter: { disableFree: true } }))).toBe(false);
    expect(allowsFree(col({ dataType: 'list' }))).toBe(false);
  });
});

describe('withChoiceFilters', () => {
  it('adds filterFn and getUniqueValues to value-list columns', () => {
    const def = withChoiceFilters(col({ accessorKey: 'props.kind', dataType: 'string' }));
    expect(def.filterFn).toBe(inValuesFilter);
    expect(def.getUniqueValues!({ props: { kind: '' } }, 0)).toEqual([null]);
  });

  it('list picks any / all with match', () => {
    expect(withChoiceFilters(col({ accessorKey: 'tags', dataType: 'list' })).filterFn).toBe(listAnyFilter);
    expect(withChoiceFilters(col({ accessorKey: 'tags', dataType: 'list', floatingFilter: { match: 'all' } })).filterFn).toBe(listAllFilter);
  });

  it("keeps the column's own filterFn", () => {
    const own = () => true;
    expect(withChoiceFilters(col({ accessorKey: 'a', dataType: 'string', filterFn: own })).filterFn).toBe(own);
    expect(withChoiceFilters(col({ accessorKey: 'a', dataType: 'badge', options: ['a'], filterFn: own })).filterFn).toBe(own);
  });

  it("enum / badge with options use exact match; text operators use TanStack's functions", () => {
    expect(withChoiceFilters(col({ accessorKey: 'a', dataType: 'badge', options: ['a'] })).filterFn).toBe(selectFilter);
    expect(withChoiceFilters(col({ accessorKey: 'a', dataType: 'string', floatingFilter: { operator: 'contains' } })).filterFn).toBe('includesString');
    expect(withChoiceFilters(col({ accessorKey: 'a', dataType: 'string', floatingFilter: { operator: 'equals' } })).filterFn).toBe('equalsString');
  });

  it('adds nothing to columns with type-specific inputs (number etc.)', () => {
    const def = col({ accessorKey: 'a', dataType: 'number', floatingFilter: { operator: 'between' } });
    expect(withChoiceFilters(def)).toBe(def);
  });
});

describe('labelOf / compareValues', () => {
  it('null uses the blank label', () => {
    expect(labelOf(null, '(Blank)')).toBe('(Blank)');
    expect(labelOf(12, '(Blank)')).toBe('12');
  });

  it('blanks first, numbers in numeric order, others in string order', () => {
    const collator = new Intl.Collator('ja');
    expect([10, null, 9, 100].sort((a, b) => compareValues(a, b, collator))).toEqual([null, 9, 10, 100]);
    expect(['b', null, 'a'].sort((a, b) => compareValues(a, b, collator))).toEqual([null, 'a', 'b']);
  });
});
