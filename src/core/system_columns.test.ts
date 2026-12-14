import { describe, expect, it } from 'vitest';
import { ACTIONS_COLUMN_ID, SELECT_COLUMN_ID, isSystemColumn, withSystemColumns, withoutSystemColumns } from './system_columns';

describe('system columns', () => {
  it('puts the selection column first on the left and the actions column last on the right', () => {
    expect(withSystemColumns({ left: ['uid'], right: ['note'] }, { select: true, actions: true })).toEqual({
      left: [SELECT_COLUMN_ID, 'uid'],
      right: ['note', ACTIONS_COLUMN_ID],
    });
  });

  it('does not add them when not needed, and removes stray ones', () => {
    expect(withSystemColumns({ left: ['uid', SELECT_COLUMN_ID], right: [ACTIONS_COLUMN_ID] }, { select: false, actions: false })).toEqual({ left: ['uid'], right: [] });
    expect(withSystemColumns({}, { select: true, actions: false })).toEqual({ left: [SELECT_COLUMN_ID], right: [] });
  });

  it('does not add them twice', () => {
    const once = withSystemColumns({ left: ['uid'] }, { select: true, actions: true });
    expect(withSystemColumns(once, { select: true, actions: true })).toEqual(once);
  });

  it('removes them for saving', () => {
    expect(withoutSystemColumns({ left: [SELECT_COLUMN_ID, 'uid'], right: [ACTIONS_COLUMN_ID] })).toEqual({ left: ['uid'], right: [] });
    expect(isSystemColumn(SELECT_COLUMN_ID)).toBe(true);
    expect(isSystemColumn('uid')).toBe(false);
  });
});
