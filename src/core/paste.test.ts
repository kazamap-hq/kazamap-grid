import { describe, expect, it } from 'vitest';
import type { KazamapColumnDef } from '../types';
import { pasteValueOf } from './paste';
import { resolveHandlers } from './plugins';
import { GRID_LOCALE_EN, GRID_LOCALE_JA } from './locales';

const handlers = resolveHandlers([], GRID_LOCALE_JA);
const m = GRID_LOCALE_JA.messages;
type Column = Omit<KazamapColumnDef<any>, 'accessorKey'>;
const paste = (text: string, c: Column, h = handlers) => {
  const column = { accessorKey: 'v', ...c } as KazamapColumnDef<any>;
  return pasteValueOf(text, column, column.dataType ? h.get(column.dataType) : undefined, m);
};

describe('pasteValueOf', () => {
  it('reads with the same rules as the editor (full-width and comma-separated numbers, date separators, options, empty)', () => {
    expect(paste('１,２３４', { dataType: 'number' })).toEqual({ value: 1234 });
    expect(paste('abc', { dataType: 'number' })).toEqual({ error: 'number' });
    expect(paste('2026/1/5', { dataType: 'date' })).toEqual({ value: '2026-01-05' });
    expect(paste('Mission', { dataType: 'badge', options: ['Mission'] })).toEqual({ value: 'Mission' });
    expect(paste('Sunset', { dataType: 'enum', options: ['Mission'] })).toEqual({ error: 'option' });
    expect(paste(' a ', { dataType: 'string' })).toEqual({ value: ' a ' });
    expect(paste('', { dataType: 'string', nullable: true })).toEqual({ value: null });
    expect(paste('', { dataType: 'string', allowEmpty: true })).toEqual({ value: '' });
    expect(paste('', { dataType: 'number' })).toEqual({ error: 'required' });
  });

  it('boolean: accepts true / false, booleanValues as text, and labels, and writes in the booleanValues form', () => {
    expect(paste('TRUE', { dataType: 'boolean' })).toEqual({ value: true });
    expect(paste('false', { dataType: 'boolean' })).toEqual({ value: false });
    expect(paste('1', { dataType: 'boolean', booleanValues: { true: 1, false: 0 } })).toEqual({ value: 1 });
    expect(paste('false', { dataType: 'boolean', booleanValues: { true: 1, false: 0 } })).toEqual({ value: 0 });
    expect(paste('Yes', { dataType: 'boolean', booleanLabels: { true: 'Yes', false: 'No' } })).toEqual({ value: true });
    expect(paste('', { dataType: 'boolean', nullable: true })).toEqual({ value: null });
    expect(paste('', { dataType: 'boolean' })).toEqual({ error: 'required' });
    expect(paste('maybe', { dataType: 'boolean' })).toEqual({ error: 'boolean' });
  });

  it('list: reads the copy text (comma-separated); rejects tags not in the list with disableFree, and empty for non-empty columns', () => {
    expect(paste('a, b, a', { dataType: 'list' })).toEqual({ value: ['a', 'b'] });
    expect(paste('', { dataType: 'list', allowEmpty: true })).toEqual({ value: [] });
    expect(paste('', { dataType: 'list' })).toEqual({ error: 'invalid' });
    expect(paste('a, z', { dataType: 'list', options: ['a'], disableFree: true })).toEqual({ error: 'invalid' });
  });

  it("does not paste into geometry or plugin-editor columns; uses the plugin's fromCopyText when there is one", () => {
    expect(paste('POINT(0 0)', { dataType: 'geometry' })).toEqual({ error: 'unsupported' });
    const custom = resolveHandlers([{ name: 'x', dataTypes: ['color'], editor: () => null }], GRID_LOCALE_EN);
    expect(paste('#fff', { dataType: 'color' }, custom)).toEqual({ error: 'unsupported' });
    const parsing = resolveHandlers([{ name: 'y', dataTypes: ['geometry'], fromCopyText: t => (t.startsWith('POINT') ? { value: { wkt: t } } : undefined) }], GRID_LOCALE_EN);
    expect(paste('POINT(0 0)', { dataType: 'geometry' }, parsing)).toEqual({ value: { wkt: 'POINT(0 0)' } });
    expect(paste('x', { dataType: 'geometry' }, parsing)).toEqual({ error: 'invalid' });
  });
});
