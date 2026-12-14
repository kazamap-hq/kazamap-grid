import { defaultColumnSizing, type Column, type Row } from '@tanstack/react-table';
import type { KazamapColumnDef, MeasureText } from '../types';
import type { CellHandler } from './plugins';

/** Number of rows to measure (longest text first). Calling measureText on every row is slow with a million rows */
const SAMPLE_ROWS = 200;
/**
 * Maximum number of rows whose text length is counted. Beyond this, rows are sampled at even intervals (the width can
 * come out narrower if the longest value is in a skipped row). Scanning all of 100k rows takes about 15ms per column,
 * which exceeds 100ms when sizing all columns
 */
const SCAN_ROWS = 20000;
/** Width range when the column definition has no minSize / maxSize */
const MIN_WIDTH = 70;
const MAX_WIDTH = 600;
/** The header's sort indicator (↕) and the gap before it */
const SORT_ICON_WIDTH = 16;
/** Slack so that rounding fractional widths does not cause an ellipsis */
const SLACK = 2;

// Reuse one canvas instead of creating one per call
let canvasContext: CanvasRenderingContext2D | null | undefined;
const context = () => {
  if (canvasContext === undefined) canvasContext = document.createElement('canvas').getContext('2d');
  return canvasContext;
};

interface FontParts {
  fontStyle: string;
  fontWeight: string | number;
  fontSize: string;
  fontFamily: string;
}

export interface CellMetrics {
  cellFont: FontParts;
  headerFont: FontParts;
  /** Font of the header sub-label (headerSubLabel). undefined if the column has none */
  subLabelFont?: FontParts;
  /** Total of left and right padding and borders */
  cellPadding: number;
  headerPadding: number;
}

const fontPartsOf = ({ fontStyle, fontWeight, fontSize, fontFamily }: CSSStyleDeclaration): FontParts => ({ fontStyle, fontWeight, fontSize, fontFamily });
const fontOf = (f: FontParts) => `${f.fontStyle} ${f.fontWeight} ${f.fontSize} ${f.fontFamily}`;

const horizontalSpace = (s: CSSStyleDeclaration) => [s.paddingLeft, s.paddingRight, s.borderLeftWidth, s.borderRightWidth].reduce((sum, v) => sum + (parseFloat(v) || 0), 0);

/**
 * Reads the font and padding from the rendered cells and header of the column (so columns styled with cellStyle are
 * matched). If virtualization left no cells of that column, uses a cell of another column except `excludeIds` (the
 * selection and actions columns the grid adds), and failing that the grid root's font
 */
export const cellMetricsOf = (grid: HTMLElement, columnId: string, excludeIds: string[]): CellMetrics => {
  const base = getComputedStyle(grid);
  const of = (tag: string) =>
    grid.querySelector(`${tag}[data-column-id="${CSS.escape(columnId)}"]`) ??
    grid.querySelector(`${tag}[data-column-id]${excludeIds.map(id => `:not([data-column-id="${CSS.escape(id)}"])`).join('')}`);
  const td = of('.kz-grid-td');
  const th = of('.kz-grid-th:not(.kz-grid-th-group)');
  const tdStyle = td ? getComputedStyle(td) : undefined;
  const thStyle = th ? getComputedStyle(th) : undefined;
  const subLabel = grid.querySelector(`.kz-grid-th[data-column-id="${CSS.escape(columnId)}"] .kz-grid-th-sublabel`);
  return {
    cellFont: fontPartsOf(tdStyle ?? base),
    headerFont: fontPartsOf(thStyle ?? base),
    subLabelFont: subLabel ? fontPartsOf(getComputedStyle(subLabel)) : undefined,
    cellPadding: tdStyle ? horizontalSpace(tdStyle) : 25,
    headerPadding: thStyle ? horizontalSpace(thStyle) : 25,
  };
};

/** Counts a full-width character as two (a rough length for picking the longest; the width is measured with measureText) */
const lengthOf = (text: string) => {
  let n = 0;
  for (let i = 0; i < text.length; i++) n += text.charCodeAt(i) >= 0x2e80 ? 2 : 1;
  return n;
};

/** `limit` items at even intervals (returned as is if there are no more than `limit`) */
export const evenlySpaced = <T>(items: T[], limit: number): T[] => {
  if (items.length <= limit) return items;
  const step = items.length / limit;
  return Array.from({ length: limit }, (_, i) => items[Math.floor(i * step)]);
};

/** The `limit` longest items (finds a threshold by counting items per length, without sorting) */
const longestOf = <T>(items: T[], lengths: number[], limit: number): T[] => {
  if (items.length <= limit) return items;
  const counts: number[] = [];
  for (const len of lengths) counts[len] = (counts[len] ?? 0) + 1;
  let threshold = counts.length - 1;
  for (let total = 0; threshold > 0; threshold--) {
    total += counts[threshold] ?? 0;
    if (total >= limit) break;
  }
  // Take everything longer than the threshold, then fill up to limit with items exactly at it
  const picked = items.filter((_, i) => lengths[i] > threshold);
  for (let i = 0; i < items.length && picked.length < limit; i++) if (lengths[i] === threshold) picked.push(items[i]);
  return picked;
};

export const defaultText = (value: unknown) => (value === null || value === undefined ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value));

/** Width that fits the column's content (header and values of `rows`). Over SCAN_ROWS rows, sampled rows are measured */
export const autoSizeWidthOf = <TData>(
  column: Column<TData, unknown>,
  rows: Row<TData>[],
  title: string,
  handler: CellHandler | undefined,
  metrics: CellMetrics,
): number | undefined => {
  const ctx = context();
  if (!ctx) return undefined;
  const measureWith = (text: string, font: FontParts) => {
    ctx.font = fontOf(font);
    return ctx.measureText(text).width;
  };
  const measure: MeasureText = (text, style) => measureWith(text, { ...metrics.cellFont, ...style });

  const colDef = column.columnDef as KazamapColumnDef<TData>;
  const toText = handler?.toText ? (v: unknown) => handler.toText!(v, colDef) : defaultText;
  // row.getValue calls table.getColumn for every uncached value (about 40ms for 20k rows × 11 columns), so call the column's accessorFn directly
  const read = column.accessorFn;
  const values = evenlySpaced(rows, SCAN_ROWS).map(r => (read ? read(r.original, r.index) : undefined));
  const texts = values.map(toText);
  const lengths = texts.map(lengthOf);
  const indexes = longestOf(
    texts.map((_, i) => i),
    lengths,
    SAMPLE_ROWS,
  );

  // The header fits the longer of the title and the sub-label
  const subLabelWidth = colDef.headerSubLabel ? measureWith(colDef.headerSubLabel, metrics.subLabelFont ?? metrics.headerFont) : 0;
  let width = Math.max(measureWith(title, metrics.headerFont), subLabelWidth) + metrics.headerPadding + (column.getCanSort() ? SORT_ICON_WIDTH : 0);
  for (const i of indexes) {
    const content = handler?.measureWidth ? handler.measureWidth(values[i], colDef, measure) : measure(texts[i]);
    width = Math.max(width, content + metrics.cellPadding + SLACK);
  }

  // TanStack fills missing minSize / maxSize with defaults, so a default value is treated as not set
  const min = colDef.minSize === undefined || colDef.minSize === defaultColumnSizing.minSize ? MIN_WIDTH : colDef.minSize;
  const max = colDef.maxSize === undefined || colDef.maxSize === defaultColumnSizing.maxSize ? MAX_WIDTH : colDef.maxSize;
  return Math.max(min, Math.min(Math.ceil(width), max));
};
