import { describe, expect, it } from 'vitest';
import { blankFromNull, editKindOf, emptyValueOf, fromDraft, toDraft } from './cell_value';

describe('editKindOf', () => {
  it('derives the editor kind from dataType', () => {
    expect(editKindOf('number')).toBe('number');
    expect(editKindOf('enum')).toBe('select');
    expect(editKindOf('badge')).toBe('select');
    expect(editKindOf('boolean')).toBe('boolean');
    expect(editKindOf('date')).toBe('date');
    expect(editKindOf('string')).toBe('text');
    expect(editKindOf(undefined)).toBe('text');
  });
});

describe('emptyValueOf', () => {
  it('text column: empty string with allowEmpty (takes precedence over nullable)', () => {
    expect(emptyValueOf({ dataType: 'string', allowEmpty: true, nullable: true })).toEqual({ value: '' });
    expect(emptyValueOf({ allowEmpty: true })).toEqual({ value: '' });
  });

  it('list column: empty array with allowEmpty', () => {
    expect(emptyValueOf({ dataType: 'list', allowEmpty: true, nullable: true })).toEqual({ value: [] });
  });

  it('NULL when nullable without allowEmpty', () => {
    expect(emptyValueOf({ dataType: 'string', nullable: true })).toEqual({ value: null });
    expect(emptyValueOf({ dataType: 'list', nullable: true })).toEqual({ value: null });
  });

  it('cannot be cleared otherwise', () => {
    expect(emptyValueOf({ dataType: 'string' })).toBeUndefined();
    expect(emptyValueOf({ dataType: 'number' })).toBeUndefined();
  });

  it('allowEmpty has no effect on columns other than text and list', () => {
    expect(emptyValueOf({ dataType: 'number', allowEmpty: true })).toBeUndefined();
    expect(emptyValueOf({ dataType: 'number', allowEmpty: true, nullable: true })).toEqual({ value: null });
    expect(emptyValueOf({ dataType: 'geometry', allowEmpty: true, nullable: true })).toEqual({ value: null });
  });
});

describe('toDraft', () => {
  it('null and undefined become empty; other values become strings', () => {
    expect(toDraft(null)).toBe('');
    expect(toDraft(undefined)).toBe('');
    expect(toDraft(0)).toBe('0');
    expect(toDraft(false)).toBe('false');
  });
});

describe('fromDraft', () => {
  it('text: an empty draft gives an empty string with allowEmpty, NULL if nullable, otherwise error: required', () => {
    expect(fromDraft('text', '', { allowEmpty: true, nullable: true })).toEqual({ value: '' });
    expect(fromDraft('text', '', { nullable: true })).toEqual({ value: null });
    expect(fromDraft('text', '')).toEqual({ error: 'required' });
  });

  it('text: a whitespace-only draft is kept as is', () => {
    expect(fromDraft('text', '  ', { nullable: true })).toEqual({ value: '  ' });
  });

  it('number: trims surrounding whitespace; error: number if not a number', () => {
    expect(fromDraft('number', ' 12.5 ')).toEqual({ value: 12.5 });
    expect(fromDraft('number', '-3')).toEqual({ value: -3 });
    expect(fromDraft('number', '1e3')).toEqual({ value: 1000 });
    expect(fromDraft('number', '12abc')).toEqual({ error: 'number' });
    expect(fromDraft('number', '1e999')).toEqual({ error: 'number' });
  });

  it('number: normalizes full-width digits, signs, and decimal points, and comma-grouped thousands', () => {
    expect(fromDraft('number', '１２３')).toEqual({ value: 123 });
    expect(fromDraft('number', '　１，２３４　')).toEqual({ value: 1234 });
    expect(fromDraft('number', '1,234,567')).toEqual({ value: 1234567 });
    expect(fromDraft('number', '－１２．５')).toEqual({ value: -12.5 });
    expect(fromDraft('number', '−3')).toEqual({ value: -3 });
    expect(fromDraft('number', '-1,234.5')).toEqual({ value: -1234.5 });
  });

  it('number: ambiguous grouping or decimals are not normalized and give an error', () => {
    expect(fromDraft('number', '1,5')).toEqual({ error: 'number' });
    expect(fromDraft('number', '1,23')).toEqual({ error: 'number' });
    expect(fromDraft('number', '1.234,5')).toEqual({ error: 'number' });
    expect(fromDraft('number', '1,234,56')).toEqual({ error: 'number' });
  });

  it('number: empty gives NULL if nullable (allowEmpty has no effect)', () => {
    expect(fromDraft('number', '  ', { nullable: true })).toEqual({ value: null });
    expect(fromDraft('number', '', { allowEmpty: true })).toEqual({ error: 'required' });
  });

  it('select: only values in the options (case-sensitive)', () => {
    expect(fromDraft('select', 'active', { options: ['active', 'closed'] })).toEqual({ value: 'active' });
    expect(fromDraft('select', 'other', { options: ['active', 'closed'] })).toEqual({ error: 'option' });
    expect(fromDraft('select', 'Active', { options: ['active', 'closed'] })).toEqual({ error: 'option' });
  });

  it('boolean', () => {
    expect(fromDraft('boolean', 'true')).toEqual({ value: true });
    expect(fromDraft('boolean', 'false')).toEqual({ value: false });
    expect(fromDraft('boolean', 'yes')).toEqual({ error: 'boolean' });
  });

  it('date: only real dates; nonexistent dates and wrong formats give different reasons', () => {
    expect(fromDraft('date', '2026-10-13')).toEqual({ value: '2026-10-13' });
    expect(fromDraft('date', '2024-02-29')).toEqual({ value: '2024-02-29' });
    expect(fromDraft('date', '2026-13-01')).toEqual({ error: 'dateNotExist' });
    expect(fromDraft('date', '2023-02-31')).toEqual({ error: 'dateNotExist' });
    expect(fromDraft('date', 'tomorrow')).toEqual({ error: 'date' });
    expect(fromDraft('date', '2026-10')).toEqual({ error: 'date' });
  });

  it('date: normalizes separators (/ .), 8 digits without separators, full-width, and missing zero padding', () => {
    expect(fromDraft('date', '2026/10/13')).toEqual({ value: '2026-10-13' });
    expect(fromDraft('date', '2026.10.13')).toEqual({ value: '2026-10-13' });
    expect(fromDraft('date', '20261013')).toEqual({ value: '2026-10-13' });
    expect(fromDraft('date', '２０２６／１０／１３')).toEqual({ value: '2026-10-13' });
    expect(fromDraft('date', '2026/1/5')).toEqual({ value: '2026-01-05' });
    expect(fromDraft('date', '2026-1-5')).toEqual({ value: '2026-01-05' });
    expect(fromDraft('date', '2026/2/31')).toEqual({ error: 'dateNotExist' });
  });
});

describe('blankFromNull', () => {
  const col = { dataType: 'string', nullable: true, enableNullButton: false };
  it('true only for a NULL cell in a nullable text column without the NULL button', () => {
    expect(blankFromNull(col, null)).toBe(true);
    expect(blankFromNull(col, 'abc')).toBe(false);
    expect(blankFromNull(col, '')).toBe(false);
  });
  it('false with the NULL button (default), when not nullable, with allowEmpty, for non-text, and for geometry', () => {
    expect(blankFromNull({ ...col, enableNullButton: undefined }, null)).toBe(false);
    expect(blankFromNull({ ...col, nullable: false }, null)).toBe(false);
    expect(blankFromNull({ ...col, allowEmpty: true }, null)).toBe(false);
    expect(blankFromNull({ ...col, dataType: 'number' }, null)).toBe(false);
    expect(blankFromNull({ ...col, dataType: 'geometry' }, null)).toBe(false);
  });
});
