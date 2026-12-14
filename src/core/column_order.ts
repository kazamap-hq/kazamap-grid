export type DropPosition = 'before' | 'after';

/**
 * Moves `ids` before or after `targetIds` in a column order (an array of column ids). Several ids or target ids (a
 * column group) are handled as one block, and the order among `ids` is kept. Returns the order unchanged when none of
 * `targetIds` is in it
 */
export const moveColumns = (order: string[], ids: string[], targetIds: string[], position: DropPosition): string[] => {
  const moving = new Set(ids);
  const rest = order.filter(id => !moving.has(id));
  const at = targetIds.map(id => rest.indexOf(id)).filter(i => i !== -1);
  if (!at.length) return order;
  rest.splice(position === 'before' ? Math.min(...at) : Math.max(...at) + 1, 0, ...order.filter(id => moving.has(id)));
  return rest;
};
