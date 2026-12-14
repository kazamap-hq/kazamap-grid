import type { FilterFn } from '@tanstack/react-table';
import { isBlank } from './distinct';
import { formatMessage, type GridLocale } from './locales';

// date / timestamp columns. A cell value may be an ISO string, a Date, or epoch milliseconds

/**
 * Filter value of a date column (YYYY-MM-DD; not a Date, which does not survive JSON).
 * from and to are inclusive (to runs to the end of that day). blank keeps only blank (NULL) rows.
 * For columns with floatingFilter.withTime, YYYY-MM-DDTHH:mm (wall-clock time in timeZone; to runs to the end of that minute)
 */
export interface DateFilterValue {
  from?: string;
  to?: string;
  blank?: boolean;
}

const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

const pad = (n: number) => String(n).padStart(2, '0');

const formatters = new Map<string, Intl.DateTimeFormat>();

const formatterOf = (timeZone: string) => {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    formatters.set(timeZone, f);
  }
  return f;
};

/** The day (YYYY-MM-DD), hour, and minute. Without timeZone, the runtime's time zone */
const wallClockOf = (d: Date, timeZone?: string) => {
  if (!timeZone) return { key: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, hour: d.getHours(), minute: d.getMinutes() };
  const p = Object.fromEntries(
    formatterOf(timeZone)
      .formatToParts(d)
      .map(x => [x.type, x.value]),
  );
  return { key: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), minute: Number(p.minute) };
};

export const toDateKey = (d: Date, timeZone?: string) => wallClockOf(d, timeZone).key;

/** Default display: YYYY-MM-DD at 0:00, otherwise YYYY-MM-DD HH:mm (wall-clock time in timeZone) */
export const defaultFormatDate = (d: Date, timeZone?: string) => {
  const { key, hour, minute } = wallClockOf(d, timeZone);
  return hour || minute ? `${key} ${pad(hour)}:${pad(minute)}` : key;
};

/** Cell value → Date. YYYY-MM-DD is 0:00 local time (new Date() would read it as UTC). undefined if it cannot be parsed */
export const toDate = (v: unknown): Date | undefined => {
  if (isBlank(v)) return undefined;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? undefined : v;
  if (typeof v === 'string' && DATE_ONLY_RE.test(v)) {
    const [y, m, d] = v.split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  if (typeof v !== 'string' && typeof v !== 'number') return undefined;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? undefined : d;
};

/** The day (YYYY-MM-DD) of a cell value. A plain YYYY-MM-DD value is that day regardless of time zone */
export const dateKeyOf = (v: unknown, timeZone?: string): string | undefined => {
  if (typeof v === 'string' && DATE_ONLY_RE.test(v)) return v;
  const d = toDate(v);
  return d && toDateKey(d, timeZone);
};

/** Text for display and auto-size. Unparsable values are returned as is. Without `format`, the default display in timeZone */
export const formatDateValue = (v: unknown, locale: GridLocale, format?: (d: Date, locale: GridLocale) => string): string => {
  if (isBlank(v)) return '';
  if (!format && typeof v === 'string' && DATE_ONLY_RE.test(v)) return v;
  const d = toDate(v);
  if (!d) return String(v);
  return format ? format(d, locale) : defaultFormatDate(d, locale.timeZone);
};

/** Date and time of a cell value (YYYY-MM-DDTHH:mm in timeZone). A plain YYYY-MM-DD value is 0:00 of that day */
export const dateTimeKeyOf = (v: unknown, timeZone?: string): string | undefined => {
  if (typeof v === 'string' && DATE_ONLY_RE.test(v)) return `${v}T00:00`;
  const d = toDate(v);
  if (!d) return undefined;
  const { key, hour, minute } = wallClockOf(d, timeZone);
  return `${key}T${pad(hour)}:${pad(minute)}`;
};

/** Normalizes the filter's from / to to minutes (a date-only from is 0:00 of that day, a date-only to is 23:59) */
export const dateRangeStart = (from: string) => (from.length > 10 ? from.slice(0, 16) : `${from}T00:00`);
export const dateRangeEnd = (to: string) => (to.length > 10 ? to.slice(0, 16) : `${to}T23:59`);

/** Date range filter. timestamp columns are also compared by day (or by minute when a time is given), in timeZone */
export const dateFilterOf = (timeZone?: string): FilterFn<any> => {
  const filter: FilterFn<any> = (row, columnId, f: DateFilterValue) => {
    const v = row.getValue(columnId);
    if (f.blank) return isBlank(v);
    const key = dateTimeKeyOf(v, timeZone);
    if (!key) return false;
    return (!f.from || key >= dateRangeStart(f.from)) && (!f.to || key <= dateRangeEnd(f.to));
  };
  filter.autoRemove = (f?: DateFilterValue) => !f || (!f.blank && !f.from && !f.to);
  return filter;
};

/** Summary shown on the floating filter button */
export const dateFilterSummary = (f: DateFilterValue | undefined, { lang, messages: m }: GridLocale): string => {
  if (!f) return m.filter.all;
  if (f.blank) return m.filter.blank;
  // With a time, show YYYY-MM-DD HH:mm
  const from = f.from?.replace('T', ' ');
  const to = f.to?.replace('T', ' ');
  if (from && to) return from === to ? from : formatMessage(m.date.range, { from, to }, lang);
  return from ? formatMessage(m.date.fromOnly, { from }, lang) : to ? formatMessage(m.date.toOnly, { to }, lang) : m.filter.all;
};
