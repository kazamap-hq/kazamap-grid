import { describe, expect, it } from 'vitest';
import type { KazamapColumnDef } from '../types';
import { pinningOfColumns, sanitizeColumnState } from './column_state';

type Row = Record<string, unknown>;

const columns: KazamapColumnDef<Row>[] = [
  { accessorKey: 'uid', header: 'UID', pinned: 'left' },
  { accessorKey: 'name', header: 'Name' },
  { accessorKey: 'props.kind', header: 'Kind' },
  {
    header: 'Location',
    pinned: 'right',
    columns: [
      { accessorKey: 'ward', header: 'Ward' },
      { id: 'geom', header: 'Shape', pinned: 'left' },
    ] as KazamapColumnDef<Row>[],
  },
];

describe('pinningOfColumns', () => {
  it("builds the initial pinning from pinned (columns in a group inherit the parent's pinned; their own pinned wins)", () => {
    expect(pinningOfColumns(columns)).toEqual({ left: ['uid', 'geom'], right: ['ward'] });
  });
});

describe('sanitizeColumnState', () => {
  it('drops column ids not in the current definitions (ids use accessorKey with . replaced by _)', () => {
    const res = sanitizeColumnState(columns, {
      version: 1,
      visibility: { name: false, gone: false },
      order: ['gone', 'props_kind', 'name'],
      pinning: { left: ['uid', 'gone'], right: ['gone'] },
      sizing: { name: 200, gone: 50 },
      density: 'compact',
      filters: [
        { id: 'name', value: 'a' },
        { id: 'gone', value: 'b' },
      ],
      sorting: [
        { id: 'gone', desc: true },
        { id: 'ward', desc: false },
      ],
    });
    expect(res).toEqual({
      version: 1,
      visibility: { name: false },
      order: ['props_kind', 'name'],
      pinning: { left: ['uid'], right: [] },
      sizing: { name: 200 },
      density: 'compact',
      filters: [{ id: 'name', value: 'a' }],
      sorting: [{ id: 'ward', desc: false }],
    });
  });

  it('leaves missing fields undefined for older states (only visibility and order)', () => {
    const res = sanitizeColumnState(columns, { visibility: { name: true }, order: ['name'] });
    expect(res.visibility).toEqual({ name: true });
    expect(res.order).toEqual(['name']);
    expect(res.pinning).toBeUndefined();
    expect(res.sizing).toBeUndefined();
    expect(res.filters).toBeUndefined();
    expect(res.sorting).toBeUndefined();
  });

  it('fills a missing pinning side with an array; nothing saved gives an empty state', () => {
    expect(sanitizeColumnState(columns, { pinning: { left: ['uid'] } as never }).pinning).toEqual({ left: ['uid'], right: [] });
    expect(sanitizeColumnState(columns).order).toBeUndefined();
  });
});
