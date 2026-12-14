// Conversion between a cell editor's draft (a string) and the value. A draft that cannot be parsed is not committed

export type EditKind = 'text' | 'number' | 'select' | 'boolean' | 'date';

export const editKindOf = (dataType: string | undefined): EditKind => {
  switch (dataType) {
    case 'number':
      return 'number';
    case 'enum':
    case 'badge':
      return 'select';
    case 'boolean':
      return 'boolean';
    case 'date':
      return 'date';
    default:
      return 'text';
  }
};

/**
 * The value when a cell is cleared (Delete), the same as committing an empty editor: an empty string or empty array
 * for text and list columns with allowEmpty, otherwise NULL if nullable, otherwise it cannot be cleared (undefined)
 */
export const emptyValueOf = (column: { dataType?: string; nullable?: boolean; allowEmpty?: boolean }): { value: unknown } | undefined => {
  if (column.allowEmpty && column.dataType === 'list') return { value: [] };
  if (column.allowEmpty && editKindOf(column.dataType) === 'text' && column.dataType !== 'geometry') return { value: '' };
  return column.nullable ? { value: null } : undefined;
};

/**
 * Whether pressing Enter on an untouched editor of a NULL cell stores an empty string.
 * Only for nullable text columns without the NULL button (enableNullButton: false): NULL can be set with Delete, so
 * this is the way to enter an empty string
 */
export const blankFromNull = (column: { dataType?: string; nullable?: boolean; allowEmpty?: boolean; enableNullButton?: boolean }, value: unknown): boolean =>
  column.enableNullButton === false && Boolean(column.nullable) && !column.allowEmpty && value === null && editKindOf(column.dataType) === 'text' && column.dataType !== 'geometry';

export const toDraft = (value: unknown): string => (value === null || value === undefined ? '' : String(value));

const DECIMAL_RE = /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/;
/** Comma-grouped thousands (1,234 / -1,234,567.5). Values like 1,23 or 1,5 whose groups do not fit are not treated as grouped */
const GROUPED_RE = /^[+-]?\d{1,3}(,\d{3})+(\.\d*)?$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Converts full-width digits, signs, decimal points, commas, and separators to half-width (other characters are left alone) */
const toHalfWidth = (s: string): string =>
  s
    .replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[－−ー‐]/g, '-')
    .replace(/＋/g, '+')
    .replace(/[．。]/g, '.')
    .replace(/[，、]/g, ',')
    .replace(/／/g, '/');

/** Whether it is a real date in YYYY-MM-DD (excluding dates that roll over into the next month, like 2023-02-31) */
const isRealDate = (s: string): boolean => {
  if (!DATE_RE.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
};

/** Why a draft could not be parsed (the messages shown are editor.errors in locales) */
export type DraftError = 'required' | 'number' | 'date' | 'dateNotExist' | 'option' | 'boolean';

export type DraftResult = { value: unknown; error?: undefined } | { value?: undefined; error: DraftError };

export interface DraftRules {
  /** Options of an enum / badge column */
  options?: string[];
  /** Empty becomes NULL */
  nullable?: boolean;
  /** An empty text draft stays an empty string (not NULL) */
  allowEmpty?: boolean;
}

const parseNumber = (raw: string): number | undefined => {
  let s = toHalfWidth(raw);
  if (GROUPED_RE.test(s)) s = s.replace(/,/g, '');
  return DECIMAL_RE.test(s) && Number.isFinite(Number(s)) ? Number(s) : undefined;
};

/** 2026-10-13, 2026/10/13, 2026.10.13, 20261013 (full-width allowed; single-digit month and day allowed) → YYYY-MM-DD. undefined if it does not match */
const normalizeDate = (raw: string): string | undefined => {
  const s = toHalfWidth(raw);
  const m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s) ?? /^(\d{4})(\d{2})(\d{2})$/.exec(s);
  return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : undefined;
};

/**
 * Draft → value. Fixable input (full-width characters, comma grouping, date separators, etc.) is normalized; otherwise
 * returns an error with the reason (the input shows the error and stays open).
 * An empty draft gives an empty string for text with allowEmpty, otherwise NULL if nullable, otherwise error: 'required'
 */
export const fromDraft = (kind: EditKind, draft: string, { options = [], nullable = false, allowEmpty = false }: DraftRules = {}): DraftResult => {
  const s = draft.trim();
  if (kind === 'text' ? draft === '' : s === '') {
    if (allowEmpty && kind === 'text') return { value: '' };
    return nullable ? { value: null } : { error: 'required' };
  }
  switch (kind) {
    case 'text':
      return { value: draft };
    case 'number': {
      const n = parseNumber(s);
      return n === undefined ? { error: 'number' } : { value: n };
    }
    case 'select':
      return options.includes(draft) ? { value: draft } : { error: 'option' };
    case 'boolean':
      return s === 'true' || s === 'false' ? { value: s === 'true' } : { error: 'boolean' };
    case 'date': {
      const normalized = normalizeDate(s);
      if (normalized === undefined) return { error: 'date' };
      return isRealDate(normalized) ? { value: normalized } : { error: 'dateNotExist' };
    }
  }
};
