import { describe, expect, it } from 'vitest';
import { passes } from '../test/fake_row';
import { numberFilter, numberFilterTextFor, parseNumberFilter } from './number_filter';

describe('parseNumberFilter', () => {
  it('empty gives no filter (undefined); unparsable input gives null', () => {
    expect(parseNumberFilter('eq', '  ')).toBeUndefined();
    expect(parseNumberFilter('eq', 'abc')).toBeNull();
    expect(parseNumberFilter('gte', ' 12.5 ')).toEqual({ op: 'gte', value: 12.5 });
    expect(parseNumberFilter('ne', '-3')).toEqual({ op: 'ne', value: -3 });
  });

  it('blank ignores the input', () => {
    expect(parseNumberFilter('blank', '')).toEqual({ op: 'blank' });
    expect(parseNumberFilter('blank', '12')).toEqual({ op: 'blank' });
  });

  it('range: separators are 〜 ~ .. – to; one side is enough', () => {
    expect(parseNumberFilter('range', '100〜500')).toEqual({ op: 'range', min: 100, max: 500 });
    expect(parseNumberFilter('range', '100 ~ 500')).toEqual({ op: 'range', min: 100, max: 500 });
    expect(parseNumberFilter('range', '100..500')).toEqual({ op: 'range', min: 100, max: 500 });
    expect(parseNumberFilter('range', '10 to 400')).toEqual({ op: 'range', min: 10, max: 400 });
    expect(parseNumberFilter('range', '100〜')).toEqual({ op: 'range', min: 100, max: undefined });
    expect(parseNumberFilter('range', '〜500')).toEqual({ op: 'range', min: undefined, max: 500 });
    expect(parseNumberFilter('range', '-5〜-1')).toEqual({ op: 'range', min: -5, max: -1 });
  });

  it('range: - is not a separator; a separator alone or non-numbers cannot be parsed', () => {
    expect(parseNumberFilter('range', '1-5')).toBeNull();
    expect(parseNumberFilter('range', '〜')).toBeNull();
    expect(parseNumberFilter('range', 'a〜5')).toBeNull();
    expect(parseNumberFilter('range', '100')).toBeNull();
  });

  it('a typed operator takes precedence over the button (full-width is also read)', () => {
    expect(parseNumberFilter('eq', '>9')).toEqual({ op: 'gt', value: 9 });
    expect(parseNumberFilter('eq', '< 9')).toEqual({ op: 'lt', value: 9 });
    expect(parseNumberFilter('eq', '>=9')).toEqual({ op: 'gte', value: 9 });
    expect(parseNumberFilter('eq', '=>9')).toEqual({ op: 'gte', value: 9 });
    expect(parseNumberFilter('lte', '<=-1.5')).toEqual({ op: 'lte', value: -1.5 });
    expect(parseNumberFilter('eq', '<>9')).toEqual({ op: 'ne', value: 9 });
    expect(parseNumberFilter('eq', '!=9')).toEqual({ op: 'ne', value: 9 });
    expect(parseNumberFilter('gte', '=9')).toEqual({ op: 'eq', value: 9 });
    expect(parseNumberFilter('range', '>9')).toEqual({ op: 'gt', value: 9 });
    expect(parseNumberFilter('eq', '＞＝9')).toEqual({ op: 'gte', value: 9 });
    expect(parseNumberFilter('eq', '≦9')).toEqual({ op: 'lte', value: 9 });
  });

  it('cannot be parsed when the operator is not followed by a number', () => {
    expect(parseNumberFilter('eq', '>')).toBeNull();
    expect(parseNumberFilter('eq', '>>9')).toBeNull();
    expect(parseNumberFilter('eq', '>1〜9')).toBeNull();
  });

  it('a range separator makes it a range even when the button is not range', () => {
    expect(parseNumberFilter('eq', '1 to 9')).toEqual({ op: 'range', min: 1, max: 9 });
    expect(parseNumberFilter('gte', '1〜')).toEqual({ op: 'range', min: 1, max: undefined });
    expect(parseNumberFilter('eq', '1-5')).toBeNull();
  });
});

describe('numberFilterTextFor', () => {
  it('removes a typed operator or range and keeps the number when changed with the button', () => {
    expect(numberFilterTextFor('lt', 'eq', '>9')).toBe('9');
    expect(numberFilterTextFor('gte', 'eq', '1 to 9')).toBe('1');
    expect(numberFilterTextFor('gte', 'eq', '〜9')).toBe('9');
    expect(numberFilterTextFor('range', 'eq', '1 to 9')).toBe('1 to 9');
  });

  it('leaves the text as is when nothing was typed', () => {
    expect(numberFilterTextFor('gte', 'eq', '9')).toBe('9');
    expect(numberFilterTextFor('eq', 'range', '1〜9')).toBe('1〜9');
    expect(numberFilterTextFor('gte', 'eq', 'abc')).toBe('abc');
  });
});

describe('numberFilter', () => {
  it('comparisons (numeric strings are compared as numbers)', () => {
    expect(passes(numberFilter, 42, { op: 'eq', value: 42 })).toBe(true);
    expect(passes(numberFilter, '42', { op: 'eq', value: 42 })).toBe(true);
    expect(passes(numberFilter, 41, { op: 'gte', value: 42 })).toBe(false);
    expect(passes(numberFilter, 42, { op: 'gte', value: 42 })).toBe(true);
    expect(passes(numberFilter, 42, { op: 'lte', value: 42 })).toBe(true);
    expect(passes(numberFilter, 43, { op: 'ne', value: 42 })).toBe(true);
    expect(passes(numberFilter, 42, { op: 'gt', value: 42 })).toBe(false);
    expect(passes(numberFilter, 43, { op: 'gt', value: 42 })).toBe(true);
    expect(passes(numberFilter, 42, { op: 'lt', value: 42 })).toBe(false);
    expect(passes(numberFilter, 41, { op: 'lt', value: 42 })).toBe(true);
  });

  it('range is inclusive; one side is enough', () => {
    expect(passes(numberFilter, 100, { op: 'range', min: 100, max: 500 })).toBe(true);
    expect(passes(numberFilter, 500, { op: 'range', min: 100, max: 500 })).toBe(true);
    expect(passes(numberFilter, 501, { op: 'range', min: 100, max: 500 })).toBe(false);
    expect(passes(numberFilter, 5, { op: 'range', max: 500 })).toBe(true);
    expect(passes(numberFilter, 5, { op: 'range', min: 100 })).toBe(false);
  });

  it('blank rows pass only with blank (not even with ≠)', () => {
    for (const blank of [null, undefined, '']) {
      expect(passes(numberFilter, blank, { op: 'blank' })).toBe(true);
      expect(passes(numberFilter, blank, { op: 'ne', value: 1 })).toBe(false);
      expect(passes(numberFilter, blank, { op: 'range', max: 10 })).toBe(false);
    }
    expect(passes(numberFilter, 0, { op: 'blank' })).toBe(false);
    expect(passes(numberFilter, 'abc', { op: 'blank' })).toBe(true);
  });

  it('autoRemove: removes a filter without a value (but not blank)', () => {
    const autoRemove = numberFilter.autoRemove!;
    expect(autoRemove(undefined)).toBe(true);
    expect(autoRemove({ op: 'eq' })).toBe(true);
    expect(autoRemove({ op: 'eq', value: 0 })).toBe(false);
    expect(autoRemove({ op: 'range' })).toBe(true);
    expect(autoRemove({ op: 'range', min: 0 })).toBe(false);
    expect(autoRemove({ op: 'blank' })).toBe(false);
  });
});
