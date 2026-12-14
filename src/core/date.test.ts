import { describe, expect, it } from 'vitest';
import { passes } from '../test/fake_row';
import { dateFilterOf, dateFilterSummary, dateKeyOf, defaultFormatDate, formatDateValue, toDate, toDateKey } from './date';
import { GRID_LOCALE_EN, GRID_LOCALE_JA } from './locales';

describe('toDateKey / defaultFormatDate', () => {
  // 2026-10-12 15:30 UTC = 2026-10-13 00:30 JST = 2026-10-12 11:30 New York
  const d = new Date('2026-10-12T15:30:00Z');

  it('decides the day by the wall-clock time in timeZone', () => {
    expect(toDateKey(d, 'UTC')).toBe('2026-10-12');
    expect(toDateKey(d, 'Asia/Tokyo')).toBe('2026-10-13');
    expect(toDateKey(d, 'America/New_York')).toBe('2026-10-12');
  });

  it('default display: date only at 0:00, otherwise with hours and minutes', () => {
    expect(defaultFormatDate(d, 'Asia/Tokyo')).toBe('2026-10-13 00:30');
    expect(defaultFormatDate(new Date('2026-10-12T15:00:00Z'), 'Asia/Tokyo')).toBe('2026-10-13');
    expect(defaultFormatDate(d, 'UTC')).toBe('2026-10-12 15:30');
  });

  it('uses the runtime time zone without timeZone', () => {
    const local = new Date(2026, 9, 13, 8, 5);
    expect(toDateKey(local)).toBe('2026-10-13');
    expect(defaultFormatDate(local)).toBe('2026-10-13 08:05');
  });
});

describe('toDate / dateKeyOf', () => {
  it('reads YYYY-MM-DD as 0:00 local time (not UTC)', () => {
    const d = toDate('2026-10-13')!;
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours()]).toEqual([2026, 9, 13, 0]);
  });

  it('reads ISO strings, Dates, and epoch milliseconds; blank and unparsable values give undefined', () => {
    const iso = '2026-10-12T15:30:00Z';
    expect(toDate(iso)!.getTime()).toBe(Date.parse(iso));
    expect(toDate(Date.parse(iso))!.getTime()).toBe(Date.parse(iso));
    expect(toDate(new Date(iso))!.getTime()).toBe(Date.parse(iso));
    expect(toDate(null)).toBeUndefined();
    expect(toDate('')).toBeUndefined();
    expect(toDate('abc')).toBeUndefined();
    expect(toDate(new Date('abc'))).toBeUndefined();
    expect(toDate(true)).toBeUndefined();
  });

  it('a plain YYYY-MM-DD value is that day regardless of time zone', () => {
    expect(dateKeyOf('2026-10-13', 'America/New_York')).toBe('2026-10-13');
    expect(dateKeyOf('2026-10-12T15:30:00Z', 'Asia/Tokyo')).toBe('2026-10-13');
    expect(dateKeyOf(Date.parse('2026-10-12T15:30:00Z'), 'UTC')).toBe('2026-10-12');
    expect(dateKeyOf(null, 'UTC')).toBeUndefined();
  });
});

describe('formatDateValue', () => {
  const tokyo = { ...GRID_LOCALE_JA, timeZone: 'Asia/Tokyo' };

  it('blank gives empty; YYYY-MM-DD and unparsable values are returned as is', () => {
    expect(formatDateValue(null, tokyo)).toBe('');
    expect(formatDateValue('2026-10-13', tokyo)).toBe('2026-10-13');
    expect(formatDateValue('yesterday', tokyo)).toBe('yesterday');
  });

  it("formats timestamps in the locale's timeZone, or with format when given", () => {
    expect(formatDateValue('2026-10-12T15:30:00Z', tokyo)).toBe('2026-10-13 00:30');
    expect(formatDateValue('2026-10-12T15:30:00Z', tokyo, (d, locale) => `${locale.lang}:${d.getUTCFullYear()}`)).toBe('ja-JP:2026');
  });
});

describe('dateFilterOf', () => {
  const filter = dateFilterOf('Asia/Tokyo');

  it('from and to are inclusive (to runs to the end of the day)', () => {
    const range = { from: '2026-10-01', to: '2026-10-13' };
    expect(passes(filter, '2026-10-13T23:59:00+09:00', range)).toBe(true);
    expect(passes(filter, '2026-10-14T00:00:00+09:00', range)).toBe(false);
    expect(passes(filter, '2026-10-01T00:00:00+09:00', range)).toBe(true);
    expect(passes(filter, '2026-09-30T23:59:00+09:00', range)).toBe(false);
    expect(passes(filter, '2026-10-13', range)).toBe(true);
  });

  it('decides the day by the wall-clock time in timeZone', () => {
    // 10-12 in UTC, but 10-13 in Tokyo
    expect(passes(filter, '2026-10-12T15:30:00Z', { from: '2026-10-13' })).toBe(true);
    expect(passes(dateFilterOf('UTC'), '2026-10-12T15:30:00Z', { from: '2026-10-13' })).toBe(false);
  });

  it('accepts one side only; blank and unparsable values do not pass', () => {
    expect(passes(filter, '2026-10-13', { from: '2026-10-13' })).toBe(true);
    expect(passes(filter, '2026-10-13', { to: '2026-10-12' })).toBe(false);
    expect(passes(filter, null, { from: '2026-10-13' })).toBe(false);
    expect(passes(filter, 'abc', { to: '2026-10-13' })).toBe(false);
  });

  it('compares by minute with a time (withTime; to runs to the end of the minute); a date-only side is 0:00 / 23:59 of that day', () => {
    const range = { from: '2026-10-13T09:00', to: '2026-10-13T17:30' };
    expect(passes(filter, '2026-10-13T09:00:00+09:00', range)).toBe(true);
    expect(passes(filter, '2026-10-13T08:59:59+09:00', range)).toBe(false);
    expect(passes(filter, '2026-10-13T17:30:59+09:00', range)).toBe(true);
    expect(passes(filter, '2026-10-13T17:31:00+09:00', range)).toBe(false);
    // 00:00 UTC is 09:00 in Tokyo
    expect(passes(filter, '2026-10-13T00:00:00Z', range)).toBe(true);
    expect(passes(dateFilterOf('UTC'), '2026-10-13T00:00:00Z', range)).toBe(false);
    // A plain YYYY-MM-DD value is 0:00 of that day
    expect(passes(filter, '2026-10-13', range)).toBe(false);
    expect(passes(filter, '2026-10-13', { from: '2026-10-12T12:00', to: '2026-10-13' })).toBe(true);
    expect(passes(filter, '2026-10-13T23:59:00+09:00', { from: '2026-10-13T12:00', to: '2026-10-13' })).toBe(true);
    expect(passes(filter, '2026-10-13T11:59:00+09:00', { from: '2026-10-13T12:00', to: '2026-10-13' })).toBe(false);
  });

  it('blank keeps only blank rows', () => {
    expect(passes(filter, null, { blank: true })).toBe(true);
    expect(passes(filter, '', { blank: true })).toBe(true);
    expect(passes(filter, '2026-10-13', { blank: true })).toBe(false);
  });

  it('autoRemove: removes a filter with nothing set', () => {
    const autoRemove = filter.autoRemove!;
    expect(autoRemove(undefined)).toBe(true);
    expect(autoRemove({})).toBe(true);
    expect(autoRemove({ blank: true })).toBe(false);
    expect(autoRemove({ to: '2026-10-13' })).toBe(false);
  });
});

describe('dateFilterSummary', () => {
  it('summary shown on the button', () => {
    expect(dateFilterSummary(undefined, GRID_LOCALE_JA)).toBe('(すべて)');
    expect(dateFilterSummary({ blank: true }, GRID_LOCALE_JA)).toBe('[空白]');
    expect(dateFilterSummary({ from: '2026-10-01', to: '2026-10-13' }, GRID_LOCALE_JA)).toBe('2026-10-01〜2026-10-13');
    expect(dateFilterSummary({ from: '2026-10-13', to: '2026-10-13' }, GRID_LOCALE_JA)).toBe('2026-10-13');
    expect(dateFilterSummary({ from: '2026-10-01' }, GRID_LOCALE_JA)).toBe('2026-10-01〜');
    expect(dateFilterSummary({ to: '2026-10-13' }, GRID_LOCALE_EN)).toBe('– 2026-10-13');
    expect(dateFilterSummary({}, GRID_LOCALE_EN)).toBe('(All)');
    expect(dateFilterSummary({ from: '2026-10-13T09:00', to: '2026-10-13T17:30' }, GRID_LOCALE_JA)).toBe('2026-10-13 09:00〜2026-10-13 17:30');
  });
});
