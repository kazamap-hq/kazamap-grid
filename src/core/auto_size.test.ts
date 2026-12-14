// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { Column, Row } from '@tanstack/react-table';
import { autoSizeWidthOf, evenlySpaced, type CellMetrics } from './auto_size';

describe('evenlySpaced', () => {
  it('returns the items as is up to limit, otherwise limit items at even intervals', () => {
    const items = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
    expect(evenlySpaced(items, 10)).toBe(items);
    expect(evenlySpaced(items, 5)).toEqual([0, 2, 4, 6, 8]);
    expect(evenlySpaced(items, 3)).toEqual([0, 3, 6]);
  });
});

describe('autoSizeWidthOf', () => {
  // jsdom has no canvas, so measure as character count × 7px
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ font: '', measureText: (t: string) => ({ width: t.length * 7 }) } as never);
  const font = { fontStyle: 'normal', fontWeight: 400, fontSize: '13px', fontFamily: 'sans-serif' };
  const metrics: CellMetrics = { cellFont: font, headerFont: font, cellPadding: 20, headerPadding: 20 };
  let reads = 0;
  const column = {
    id: 'name',
    columnDef: {},
    getCanSort: () => false,
    accessorFn: (row: string) => {
      reads++;
      return row;
    },
  } as unknown as Column<unknown, unknown>;
  const rowsOf = (texts: string[]) => texts.map((t, index) => ({ original: t, index }) as unknown as Row<unknown>);

  it('reads values of sampled rows only above 20k rows', () => {
    reads = 0;
    autoSizeWidthOf(column, rowsOf(Array.from({ length: 50000 }, (_, i) => `v${i}`)), 'Name', undefined, metrics);
    expect(reads).toBe(20000);
  });

  it('measures all rows up to 20k rows', () => {
    const texts = Array.from({ length: 1000 }, () => 'short');
    texts[999] = 'x'.repeat(40);
    // 40 characters × 7 + padding 20 + slack 2
    expect(autoSizeWidthOf(column, rowsOf(texts), 'Name', undefined, metrics)).toBe(302);
  });
});
