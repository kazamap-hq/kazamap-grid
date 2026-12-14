import type { ColumnPinningState } from '@tanstack/react-table';

// Columns the grid adds (the selection checkbox and row actions). The grid decides where they are pinned; they are not stored in ColumnState

/** Id of the selection checkbox column added first when rowSelection is 'multiple' */
export const SELECT_COLUMN_ID = '__kz_select';

/** Id of the row actions column added last when rowActions is set */
export const ACTIONS_COLUMN_ID = '__kz_actions';

export const isSystemColumn = (id: string) => id === SELECT_COLUMN_ID || id === ACTIONS_COLUMN_ID;

/** The selection column is always first among the left-pinned columns, the actions column always last among the right-pinned ones */
export const withSystemColumns = (pinning: ColumnPinningState, { select, actions }: { select: boolean; actions: boolean }): ColumnPinningState => {
  const left = (pinning.left ?? []).filter(id => !isSystemColumn(id));
  const right = (pinning.right ?? []).filter(id => !isSystemColumn(id));
  return { left: select ? [SELECT_COLUMN_ID, ...left] : left, right: actions ? [...right, ACTIONS_COLUMN_ID] : right };
};

export const withoutSystemColumns = (pinning: ColumnPinningState): ColumnPinningState => ({
  ...pinning,
  left: pinning.left?.filter(id => !isSystemColumn(id)),
  right: pinning.right?.filter(id => !isSystemColumn(id)),
});
