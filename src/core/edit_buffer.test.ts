import { describe, expect, it } from 'vitest';
import { EMPTY_EDITS, applyEdits, conflictsOf, getPath, isEqualValue, pendingCount, setCell, setPath } from './edit_buffer';

describe('setCell', () => {
  it('adds an edit (remembering the original value)', () => {
    const edits = setCell(EMPTY_EDITS, 'r1', 'name', 'B', 'A');
    expect(edits).toEqual({ r1: { name: { value: 'B', original: 'A' } } });
    expect(EMPTY_EDITS).toEqual({});
  });

  it('keeps the original value from the first edit when edited again', () => {
    const first = setCell(EMPTY_EDITS, 'r1', 'name', 'B', 'A');
    const second = setCell(first, 'r1', 'name', 'C', 'B');
    expect(second.r1.name).toEqual({ value: 'C', original: 'A' });
  });

  it('removes the edit when set back to the original (and the row when it has no edits left)', () => {
    const first = setCell(setCell(EMPTY_EDITS, 'r1', 'name', 'B', 'A'), 'r1', 'note', 'x', null);
    const second = setCell(first, 'r1', 'name', 'A', 'B');
    expect(second).toEqual({ r1: { note: { value: 'x', original: null } } });
    expect(setCell(second, 'r1', 'note', null, 'x')).toEqual({});
  });

  it('compares arrays and objects by content', () => {
    const first = setCell(EMPTY_EDITS, 'r1', 'tags', ['a'], ['a', 'b']);
    expect(setCell(first, 'r1', 'tags', ['a', 'b'], ['a'])).toEqual({});
    expect(setCell(EMPTY_EDITS, 'r1', 'tags', ['a', 'b'], ['a', 'b'])).toEqual({});
  });

  it('leaves edits of other rows alone', () => {
    const first = setCell(EMPTY_EDITS, 'r1', 'name', 'B', 'A');
    const second = setCell(first, 'r2', 'name', 'Y', 'X');
    expect(second.r1).toBe(first.r1);
    expect(pendingCount(second)).toBe(2);
  });
});

describe('isEqualValue', () => {
  it('NaN, nesting, and arrays vs objects', () => {
    expect(isEqualValue(NaN, NaN)).toBe(true);
    expect(isEqualValue({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] })).toBe(true);
    expect(isEqualValue([], {})).toBe(false);
    expect(isEqualValue(new Date('2026-01-01'), new Date('2026-12-31'))).toBe(false);
    expect(isEqualValue(new Date('2026-01-01'), new Date('2026-01-01'))).toBe(true);
    expect(isEqualValue(null, {})).toBe(false);
    expect(isEqualValue('', null)).toBe(false);
  });
});

describe('pendingCount', () => {
  it('counts edited cells', () => {
    expect(pendingCount({})).toBe(0);
    expect(pendingCount({ r1: { a: { value: 1, original: 0 }, b: { value: 1, original: 0 } }, r2: { a: { value: 1, original: 0 } } })).toBe(3);
  });
});

describe('getPath / setPath', () => {
  it('reads "a.b" and makes a shallow copy with it replaced', () => {
    const row = { id: 1, props: { name: 'A', kind: 'x' } };
    expect(getPath(row, 'props.name')).toBe('A');
    expect(getPath(row, 'none.name')).toBeUndefined();
    const next = setPath(row, 'props.name', 'B');
    expect(next).toEqual({ id: 1, props: { name: 'B', kind: 'x' } });
    expect(row.props.name).toBe('A');
  });

  it('copies arrays as arrays for array indexes (items.0.name)', () => {
    const row = { id: 1, items: [{ name: 'A' }, { name: 'B' }] };
    const next = setPath(row, 'items.0.name', 'Z');
    expect(Array.isArray(next.items)).toBe(true);
    expect(next.items).toEqual([{ name: 'Z' }, { name: 'B' }]);
    expect(next.items[1]).toBe(row.items[1]);
    expect(row.items[0].name).toBe('A');
    expect(setPath({ tags: ['a', 'b'] }, 'tags.1', 'c')).toEqual({ tags: ['a', 'c'] });
  });
});

describe('applyEdits', () => {
  const data = [
    { id: 'r1', name: 'A', props: { n: 1 } },
    { id: 'r2', name: 'X', props: { n: 2 } },
  ];
  const rowIdOf = (row: { id: string }) => row.id;
  const pathOf = (columnId: string) => ({ name: 'name', props_n: 'props.n' })[columnId];

  it('returns the same array when there are no edits', () => {
    expect(applyEdits(data, {}, rowIdOf, pathOf)).toBe(data);
  });

  it('applies edits; rows without edits keep the same object', () => {
    const next = applyEdits(data, { r1: { name: { value: 'B', original: 'A' }, props_n: { value: 9, original: 1 } } }, rowIdOf, pathOf);
    expect(next[0]).toEqual({ id: 'r1', name: 'B', props: { n: 9 } });
    expect(next[1]).toBe(data[1]);
    expect(data[0].name).toBe('A');
  });

  it('keeps arrays as arrays when editing a value inside one', () => {
    const rows = [{ id: 'r1', items: [{ n: 1 }, { n: 2 }] }];
    const next = applyEdits(rows, { r1: { items_1_n: { value: 9, original: 2 } } }, rowIdOf, c => (c === 'items_1_n' ? 'items.1.n' : undefined));
    expect(Array.isArray(next[0].items)).toBe(true);
    expect(next[0].items).toEqual([{ n: 1 }, { n: 9 }]);
    expect(rows[0].items[1].n).toBe(2);
  });

  it('does not apply edits of columns without a path (e.g. accessorFn columns)', () => {
    const next = applyEdits(data, { r1: { computed: { value: 1, original: 0 } } }, rowIdOf, pathOf);
    expect(next[0]).toBe(data[0]);
  });
});

describe('conflictsOf', () => {
  type Row = { id: string; name: string; props: { n: number }; tags?: string[] };
  const rowIdOf = (row: Row) => row.id;
  const pathOf = (columnId: string) => ({ name: 'name', props_n: 'props.n', tags: 'tags' })[columnId];
  const data: Row[] = [
    { id: 'r1', name: 'A', props: { n: 1 }, tags: ['a', 'b'] },
    { id: 'r2', name: 'X', props: { n: 2 } },
  ];

  it('is empty when data still has the values from when edited', () => {
    const edits = { r1: { name: { value: 'B', original: 'A' }, props_n: { value: 9, original: 1 } }, r2: { name: { value: 'Y', original: 'X' } } };
    expect(conflictsOf(data, edits, rowIdOf, pathOf)).toEqual({});
    expect(conflictsOf(data, EMPTY_EDITS, rowIdOf, pathOf)).toEqual({});
  });

  it('returns only cells whose value in data changed', () => {
    const edits = { r1: { name: { value: 'B', original: 'A' }, props_n: { value: 9, original: 1 } }, r2: { name: { value: 'Y', original: 'X' } } };
    const next = [{ ...data[0], name: 'Z' }, data[1]];
    expect(conflictsOf(next, edits, rowIdOf, pathOf)).toEqual({ r1: { name: { original: 'A', current: 'Z' } } });
  });

  it('nested paths (a.b)', () => {
    const edits = { r2: { props_n: { value: 9, original: 2 } } };
    const next = [data[0], { ...data[1], props: { n: 5 } }];
    expect(conflictsOf(next, edits, rowIdOf, pathOf)).toEqual({ r2: { props_n: { original: 2, current: 5 } } });
  });

  it('compares arrays and objects by content', () => {
    const edits = { r1: { tags: { value: ['a'], original: ['a', 'b'] } } };
    expect(conflictsOf([{ ...data[0], tags: ['a', 'b'] }, data[1]], edits, rowIdOf, pathOf)).toEqual({});
    expect(conflictsOf([{ ...data[0], tags: ['c'] }, data[1]], edits, rowIdOf, pathOf)).toEqual({ r1: { tags: { original: ['a', 'b'], current: ['c'] } } });
  });

  it('is not a conflict when the current value equals the edited value (right after saving and refetching)', () => {
    const edits = { r1: { name: { value: 'B', original: 'A' }, tags: { value: ['a'], original: ['a', 'b'] } } };
    expect(conflictsOf([{ ...data[0], name: 'B', tags: ['a'] }, data[1]], edits, rowIdOf, pathOf)).toEqual({});
  });

  it('leaves out rows not in data and columns without a path', () => {
    const edits = { gone: { name: { value: 'B', original: 'A' } }, r1: { computed: { value: 1, original: 0 } } };
    expect(conflictsOf(data, edits, rowIdOf, pathOf)).toEqual({});
  });
});
