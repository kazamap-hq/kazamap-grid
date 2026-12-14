import { describe, expect, it } from 'vitest';
import { GRID_LOCALE_EN, GRID_LOCALE_JA, GRID_MESSAGES_EN, createGridLocale, formatMessage, formatNumber, mergeGridMessages } from './locales';

describe('formatMessage', () => {
  it('template: fills {name}; numbers use the digit grouping of lang, names missing from vars stay as is', () => {
    expect(formatMessage('{n} 件選択', { n: 1234567 }, 'ja-JP')).toBe('1,234,567 件選択');
    expect(formatMessage('{from}〜{to}', { from: '2026-10-01', to: '2026-10-13' }, 'ja-JP')).toBe('2026-10-01〜2026-10-13');
    expect(formatMessage('{a} / {b}', { a: 1 }, 'en')).toBe('1 / {b}');
  });

  it('plural: picks the form by the rules of lang (count from n)', () => {
    const message = { one: '{n} row', other: '{n} rows' };
    expect(formatMessage(message, { n: 1 }, 'en')).toBe('1 row');
    expect(formatMessage(message, { n: 0 }, 'en')).toBe('0 rows');
    expect(formatMessage(message, { n: 2000 }, 'en')).toBe('2,000 rows');
    // Japanese has no one form, so other is used
    expect(formatMessage(message, { n: 1 }, 'ja-JP')).toBe('1 rows');
  });

  it('plural: by picks the count variable; falls back to other when the form is missing', () => {
    const message = { by: 'total', one: '{shown} / {total} row', other: '{shown} / {total} rows' };
    expect(formatMessage(message, { shown: 0, total: 1 }, 'en')).toBe('0 / 1 row');
    expect(formatMessage(message, { shown: 1, total: 20 }, 'en')).toBe('1 / 20 rows');
    expect(formatMessage({ other: '{n} шт.' }, { n: 1 }, 'ru')).toBe('1 шт.');
  });

  it('function: receives vars and lang as is', () => {
    expect(formatMessage((vars, lang) => `${lang}:${vars.n}`, { n: 1234 }, 'en')).toBe('en:1234');
  });

  it('bundled messages', () => {
    expect(formatMessage(GRID_MESSAGES_EN.toolbar.rowCount, { shown: 1, total: 1, selected: 0 }, 'en')).toBe('1 / 1 row');
    expect(formatMessage(GRID_LOCALE_JA.messages.toolbar.rowCount, { shown: 6, total: 20, selected: 0 }, 'ja-JP')).toBe('6 / 20 行');
  });
});

describe('formatNumber', () => {
  it('formats by the conventions of lang', () => {
    expect(formatNumber(1000000, 'ja-JP')).toBe('1,000,000');
    expect(formatNumber(1234.5, 'de')).toBe('1.234,5');
  });
});

describe('mergeGridMessages / createGridLocale', () => {
  it('messages left out come from base', () => {
    const messages = mergeGridMessages({ toolbar: { compact: '詰める' } });
    expect(messages.toolbar.compact).toBe('詰める');
    expect(messages.toolbar.comfortable).toBe(GRID_MESSAGES_EN.toolbar.comfortable);
    expect(messages.filter).toEqual(GRID_MESSAGES_EN.filter);
  });

  it('merges lang, timeZone and messages over base', () => {
    const locale = createGridLocale({ timeZone: 'UTC', messages: { filter: { all: '全部' } } }, GRID_LOCALE_JA);
    expect(locale.lang).toBe('ja-JP');
    expect(locale.timeZone).toBe('UTC');
    expect(locale.messages.filter.all).toBe('全部');
    expect(locale.messages.filter.blank).toBe(GRID_LOCALE_JA.messages.filter.blank);
  });

  it('timeZone overrides base when given (even undefined)', () => {
    const base = { ...GRID_LOCALE_EN, timeZone: 'Asia/Tokyo' };
    expect(createGridLocale({ lang: 'fr' }, base).timeZone).toBe('Asia/Tokyo');
    expect(createGridLocale({ timeZone: undefined }, base).timeZone).toBeUndefined();
  });
});
