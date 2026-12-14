import type { ColumnPinningState } from '@tanstack/react-table';
import type { ColumnState, KazamapColumnDef } from '../types';

type AnyColumnDef = KazamapColumnDef<any, any> & { accessorKey?: string; columns?: AnyColumnDef[] };

/** Follows how TanStack derives a column id (id → accessorKey with . replaced by _ → a string header) */
const columnIdOf = (def: AnyColumnDef): string | undefined =>
  def.id ?? (def.accessorKey ? def.accessorKey.replaceAll('.', '_') : typeof def.header === 'string' ? def.header : undefined);

/** Leaf columns (including those inside column groups), inheriting the parent's `pinned` */
const leafColumns = (columns: AnyColumnDef[], pinned?: 'left' | 'right'): { id: string; pinned?: 'left' | 'right' }[] =>
  columns.flatMap(def => {
    const p = def.pinned ?? pinned;
    if (def.columns?.length) return leafColumns(def.columns, p);
    const id = columnIdOf(def);
    return id === undefined ? [] : [{ id, pinned: p }];
  });

/** Initial pinning from the column definitions' `pinned` */
export const pinningOfColumns = (columns: KazamapColumnDef<any, any>[]): ColumnPinningState => {
  const leaves = leafColumns(columns as AnyColumnDef[]);
  return {
    left: leaves.filter(c => c.pinned === 'left').map(c => c.id),
    right: leaves.filter(c => c.pinned === 'right').map(c => c.id),
  };
};

/**
 * Drops column ids that are not in the current column definitions from a saved column state.
 * Missing fields stay undefined, so older states (without version, pinning, sizing, etc.) can still be read
 */
export const sanitizeColumnState = (columns: KazamapColumnDef<any, any>[], saved: Partial<ColumnState> = {}): Partial<ColumnState> => {
  const known = new Set(leafColumns(columns as AnyColumnDef[]).map(c => c.id));
  const has = (id: string) => known.has(id);
  const pickKeys = <V>(rec: Record<string, V> | undefined) => rec && Object.fromEntries(Object.entries(rec).filter(([id]) => has(id)));
  return {
    ...saved,
    visibility: pickKeys(saved.visibility),
    order: saved.order?.filter(has),
    pinning: saved.pinning && { left: saved.pinning.left?.filter(has) ?? [], right: saved.pinning.right?.filter(has) ?? [] },
    sizing: pickKeys(saved.sizing),
    filters: saved.filters?.filter(f => has(f.id)),
    sorting: saved.sorting?.filter(s => has(s.id)),
  };
};
