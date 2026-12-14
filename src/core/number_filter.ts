import type { FilterFn } from '@tanstack/react-table';
import { isBlank } from './distinct';
import type { GridMessages } from './locales';

export type NumberFilterOp = 'eq' | 'gte' | 'lte' | 'gt' | 'lt' | 'ne' | 'range' | 'blank';

/** The left button cycles through these in this order */
export const NUMBER_FILTER_OPS: NumberFilterOp[] = ['eq', 'gte', 'lte', 'gt', 'lt', 'ne', 'range', 'blank'];

/** The button's symbol and name (names come from the locale's messages.number; range uses the range separator, blank uses the blank label) */
export const numberFilterLabelOf = (op: NumberFilterOp, m: GridMessages): { symbol: string; title: string } => {
  const symbols: Record<NumberFilterOp, string> = { eq: '=', gte: '≧', lte: '≦', gt: '>', lt: '<', ne: '≠', range: m.number.rangeSeparator, blank: m.filter.blank };
  return { symbol: symbols[op], title: m.number[op] };
};

export interface NumberFilterValue {
  op: NumberFilterOp;
  value?: number;
  /** Lower and upper bounds for range (either may be omitted) */
  min?: number;
  max?: number;
}

const DECIMAL_RE = /^[+-]?(\d+(\.\d*)?|\.\d+)$/;
/**
 * Range separators (the input is narrow, so a range is typed in one field: "100〜500", "10 to 400"; "100〜" and "〜500"
 * set one side only). "-" is not a separator because it cannot be told apart from a minus sign
 */
const RANGE_SEPARATOR_RE = /〜|~|\.\.|–|\s*\bto\b\s*/i;

/** Operators typed at the start of the input (longest first; full-width ＞ ＜ ＝ ！ are also read) */
const OP_PREFIXES: [RegExp, NumberFilterOp][] = [
  [/^(>=|=>|≧|≥|＞＝)/, 'gte'],
  [/^(<=|=<|≦|≤|＜＝)/, 'lte'],
  [/^(!=|<>|≠|！＝|＜＞)/, 'ne'],
  [/^(>|＞)/, 'gt'],
  [/^(<|＜)/, 'lt'],
  [/^(==?|＝)/, 'eq'],
];

const parseRange = (s: string): NumberFilterValue | null => {
  const parts = s.split(RANGE_SEPARATOR_RE);
  if (parts.length !== 2) return null;
  const [lo, hi] = parts.map(p => p.trim());
  if ((lo && !DECIMAL_RE.test(lo)) || (hi && !DECIMAL_RE.test(hi)) || (!lo && !hi)) return null;
  return { op: 'range', min: lo ? Number(lo) : undefined, max: hi ? Number(hi) : undefined };
};

/**
 * Input → filter value. Empty gives undefined (no filter), unparsable input gives null.
 * An operator (">9", ">=9", "<>9") or a range ("1 to 9", "1〜9") typed in the input takes precedence over the button's operator
 */
export const parseNumberFilter = (op: NumberFilterOp, draft: string): NumberFilterValue | undefined | null => {
  if (op === 'blank') return { op };
  const s = draft.trim();
  if (!s) return undefined;
  for (const [re, prefixed] of OP_PREFIXES) {
    const m = re.exec(s);
    if (!m) continue;
    const rest = s.slice(m[0].length).trim();
    return DECIMAL_RE.test(rest) ? { op: prefixed, value: Number(rest) } : null;
  }
  if (op === 'range' || RANGE_SEPARATOR_RE.test(s)) return parseRange(s);
  return DECIMAL_RE.test(s) ? { op, value: Number(s) } : null;
};

/**
 * The input text when the operator is changed with the button. A typed operator or range is removed, leaving the number
 * (the typed one takes precedence, so leaving it would make the button have no effect)
 */
export const numberFilterTextFor = (next: NumberFilterOp, current: NumberFilterOp, draft: string): string => {
  const f = parseNumberFilter(current, draft);
  if (!f || f.op === current) return draft;
  if (f.op === 'range') return next === 'range' ? draft : String(f.min ?? f.max);
  return String(f.value);
};

const toNumber = (v: unknown): number | undefined => {
  if (isBlank(v)) return undefined;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isNaN(n) ? undefined : n;
};

/** Whether a number (undefined for blank) matches the filter. Blank matches only the blank operator (not even ≠, like SQL NULL) */
export const numberMatches = (n: number | undefined, f: NumberFilterValue): boolean => {
  if (f.op === 'blank') return n === undefined;
  if (f.op === 'range') {
    if (n === undefined) return false;
    return (f.min === undefined || n >= f.min) && (f.max === undefined || n <= f.max);
  }
  if (f.value === undefined) return true;
  if (n === undefined) return false;
  switch (f.op) {
    case 'eq':
      return n === f.value;
    case 'gte':
      return n >= f.value;
    case 'lte':
      return n <= f.value;
    case 'gt':
      return n > f.value;
    case 'lt':
      return n < f.value;
    case 'ne':
      return n !== f.value;
  }
};

export const numberFilter: FilterFn<any> = (row, columnId, f: NumberFilterValue) => numberMatches(toNumber(row.getValue(columnId)), f);
numberFilter.autoRemove = (f?: NumberFilterValue) => !f || (f.op === 'range' ? f.min === undefined && f.max === undefined : f.op !== 'blank' && f.value === undefined);
