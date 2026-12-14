import { describe, expect, it } from 'vitest';
import { fromTsv, rangeBoundsOf, toTsv } from './cell_range';

describe('rangeBoundsOf', () => {
  it('makes a range from two cells (in either direction); null for the same cell or a missing cell', () => {
    expect(rangeBoundsOf(3, 2, 1, 4)).toEqual({ rowLo: 1, rowHi: 3, colLo: 2, colHi: 4 });
    expect(rangeBoundsOf(1, 1, 1, 1)).toBeNull();
    expect(rangeBoundsOf(-1, 1, 1, 2)).toBeNull();
    expect(rangeBoundsOf(0, 0, 0, -1)).toBeNull();
  });
});

describe('toTsv', () => {
  it('separates fields with tabs and rows with newlines; quotes fields containing a tab, newline, or "', () => {
    expect(
      toTsv([
        ['a', 'b'],
        ['', 'c'],
      ]),
    ).toBe('a\tb\n\tc');
    expect(toTsv([['x\ty', 'say "hi"', 'l1\r\nl2']])).toBe('"x\ty"\t"say ""hi"""\t"l1\r\nl2"');
  });
});

describe('fromTsv', () => {
  it('splits on tabs and newlines; drops one trailing newline and reads \r\n and \r as \n', () => {
    expect(fromTsv('a\tb\n\tc')).toEqual([
      ['a', 'b'],
      ['', 'c'],
    ]);
    expect(fromTsv('a\tb\r\nc\td\r\n')).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ]);
    expect(fromTsv('a\rb')).toEqual([['a'], ['b']]);
    expect(fromTsv('a\t')).toEqual([['a', '']]);
    expect(fromTsv('x')).toEqual([['x']]);
    // Empty rows are kept (only one trailing newline is dropped)
    expect(fromTsv('a\n\nb\n')).toEqual([['a'], [''], ['b']]);
  });

  it('restores tabs, newlines, and "" inside quoted fields; a " not closed before a separator is a plain character', () => {
    expect(fromTsv('"x\ty"\t"say ""hi"""\t"l1\nl2"')).toEqual([['x\ty', 'say "hi"', 'l1\nl2']]);
    expect(fromTsv('"a"b\tc')).toEqual([['"a"b', 'c']]);
    expect(fromTsv('"open\tx')).toEqual([['"open', 'x']]);
    expect(fromTsv('5" screen')).toEqual([['5" screen']]);
    expect(fromTsv('""')).toEqual([['']]);
  });

  it('round-trips with toTsv (\r\n inside a field becomes \n)', () => {
    const rows = [
      ['a', '', 'x\ty'],
      ['say "hi"', 'l1\nl2', '"q"'],
      ['', '', ''],
    ];
    expect(fromTsv(toTsv(rows))).toEqual(rows);
    expect(fromTsv(toTsv([['l1\r\nl2']]))).toEqual([['l1\nl2']]);
  });
});
