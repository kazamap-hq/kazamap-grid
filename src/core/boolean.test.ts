import { describe, expect, it } from 'vitest';
import { passes } from '../test/fake_row';
import { booleanFilter, booleanFilterOf, booleanLabelsOf, nextBoolean, readBoolean, writeBoolean } from './boolean';
import { BLANK_OPTION } from './distinct';
import { GRID_MESSAGES_JA } from './locales';

describe('nextBoolean', () => {
  it('cycles NULL → true → false → NULL when nullable', () => {
    expect(nextBoolean(null, true)).toBe(true);
    expect(nextBoolean(true, true)).toBe(false);
    expect(nextBoolean(false, true)).toBeNull();
  });

  it('toggles between true and false when not nullable (NULL and undefined go to true)', () => {
    expect(nextBoolean(true, false)).toBe(false);
    expect(nextBoolean(false, false)).toBe(true);
    expect(nextBoolean(null, false)).toBe(true);
    expect(nextBoolean(undefined, false)).toBe(true);
  });
});

describe('booleanFilter', () => {
  it('true and false match exactly; BLANK_OPTION matches blanks', () => {
    expect(passes(booleanFilter, true, true)).toBe(true);
    expect(passes(booleanFilter, false, true)).toBe(false);
    expect(passes(booleanFilter, null, false)).toBe(false);
    expect(passes(booleanFilter, null, BLANK_OPTION)).toBe(true);
    expect(passes(booleanFilter, false, BLANK_OPTION)).toBe(false);
    // The string 'true' is not treated as true (mapping is up to the caller)
    expect(passes(booleanFilter, 'true', true)).toBe(false);
  });
});

describe('booleanValues', () => {
  const bits = { booleanValues: { true: 1, false: 0 } };

  it("readBoolean: reads by the column's representation (compared with ===; other values give undefined, NULL gives null)", () => {
    expect([readBoolean(1, bits), readBoolean(0, bits), readBoolean(null, bits), readBoolean(undefined, bits)]).toEqual([true, false, null, null]);
    expect([readBoolean('1', bits), readBoolean(true, bits)]).toEqual([undefined, undefined]);
    expect([readBoolean(true, {}), readBoolean(false, {}), readBoolean('true', {})]).toEqual([true, false, undefined]);
    expect(readBoolean('false', { booleanValues: { true: 'true', false: 'false' } })).toBe(false);
  });

  it("writeBoolean: writes back in the column's representation (NULL stays NULL)", () => {
    expect([writeBoolean(true, bits), writeBoolean(false, bits), writeBoolean(null, bits)]).toEqual([1, 0, null]);
    expect([writeBoolean(true, {}), writeBoolean(false, {})]).toEqual([true, false]);
  });

  it('booleanFilterOf: the filter value stays true / false', () => {
    const filter = booleanFilterOf(bits);
    expect(passes(filter, 1, true)).toBe(true);
    expect(passes(filter, 0, true)).toBe(false);
    expect(passes(filter, 0, false)).toBe(true);
    expect(passes(filter, true, true)).toBe(false);
    expect(passes(filter, null, BLANK_OPTION)).toBe(true);
  });
});

describe('booleanLabelsOf', () => {
  it("merges the column's booleanLabels over the locale's labels", () => {
    const labels = booleanLabelsOf({ header: 'x', booleanLabels: { true: 'Present' } } as never, GRID_MESSAGES_JA);
    expect(labels.true).toBe('Present');
    expect(labels.false).toBe(GRID_MESSAGES_JA.boolean.false);
  });
});
