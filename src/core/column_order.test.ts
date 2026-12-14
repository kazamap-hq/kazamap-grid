import { describe, expect, it } from 'vitest';
import { moveColumns } from './column_order';

describe('moveColumns', () => {
  const order = ['a', 'b', 'c', 'd', 'e'];

  it('moves one column before or after another', () => {
    expect(moveColumns(order, ['d'], ['b'], 'before')).toEqual(['a', 'd', 'b', 'c', 'e']);
    expect(moveColumns(order, ['a'], ['c'], 'after')).toEqual(['b', 'c', 'a', 'd', 'e']);
    expect(moveColumns(order, ['a'], ['e'], 'after')).toEqual(['b', 'c', 'd', 'e', 'a']);
  });

  it('returns the same order when the move does not change it', () => {
    expect(moveColumns(order, ['b'], ['c'], 'before')).toEqual(order);
    expect(moveColumns(order, ['b'], ['a'], 'after')).toEqual(order);
  });

  it('column groups: moves them as one block outside the target group (keeping the inner order)', () => {
    expect(moveColumns(order, ['d', 'e'], ['a', 'b'], 'before')).toEqual(['d', 'e', 'a', 'b', 'c']);
    expect(moveColumns(order, ['a'], ['c', 'd'], 'after')).toEqual(['b', 'c', 'd', 'a', 'e']);
    // Ids that are apart in the order are inserted together
    expect(moveColumns(order, ['a', 'c'], ['e'], 'before')).toEqual(['b', 'd', 'a', 'c', 'e']);
  });

  it('leaves the order unchanged when the target is not in it', () => {
    expect(moveColumns(order, ['a'], ['x'], 'before')).toBe(order);
    expect(moveColumns(order, ['a'], ['a'], 'after')).toBe(order);
  });
});
