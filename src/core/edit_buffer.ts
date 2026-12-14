import type { EditBuffer, EditConflict, EditConflicts } from '../types';

export const EMPTY_EDITS: EditBuffer = {};

export const isEqualValue = (a: unknown, b: unknown): boolean => {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  // Dates have no enumerable properties, so comparing keys would always find them equal
  if (a instanceof Date || b instanceof Date) return a instanceof Date && b instanceof Date && Object.is(a.getTime(), b.getTime());
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every(k => isEqualValue((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
};

/** Sets a cell's value. Setting it back to the value before the first edit removes the cell's edit */
export const setCell = (edits: EditBuffer, rowId: string, columnId: string, value: unknown, original: unknown): EditBuffer => {
  const row = edits[rowId] ?? {};
  const base = columnId in row ? row[columnId].original : original;
  const { [columnId]: _dropped, ...rest } = row;
  const nextRow = isEqualValue(value, base) ? rest : { ...rest, [columnId]: { value, original: base } };
  const { [rowId]: _droppedRow, ...others } = edits;
  return Object.keys(nextRow).length ? { ...others, [rowId]: nextRow } : others;
};

export const pendingCount = (edits: EditBuffer) => Object.values(edits).reduce((n, row) => n + Object.keys(row).length, 0);

export const getPath = (row: unknown, path: string): unknown => path.split('.').reduce<unknown>((v, k) => (v == null ? undefined : (v as Record<string, unknown>)[k]), row);

/** A shallow copy with the value at `path` (an accessorKey; "a.b" allowed) replaced */
export const setPath = <T>(row: T, path: string, value: unknown): T => {
  const [head, ...tail] = path.split('.');
  const obj = (row ?? {}) as Record<string, unknown>;
  const next = tail.length ? setPath(obj[head], tail.join('.'), value) : value;
  // Copy arrays (items.0.name) as arrays (spreading would turn them into objects)
  if (Array.isArray(obj)) {
    const copy = obj.slice() as unknown[];
    copy[Number(head)] = next;
    return copy as T;
  }
  return { ...obj, [head]: next } as T;
};

/** Applies pending edits over `data` (rows without edits keep the same object) */
export const applyEdits = <T>(data: T[], edits: EditBuffer, rowIdOf: (row: T, index: number) => string, pathOf: (columnId: string) => string | undefined): T[] => {
  if (!Object.keys(edits).length) return data;
  return data.map((row, i) => {
    const rowEdits = edits[rowIdOf(row, i)];
    if (!rowEdits) return row;
    return Object.entries(rowEdits).reduce((r, [columnId, { value }]) => {
      const path = pathOf(columnId);
      return path ? setPath(r, path, value) : r;
    }, row);
  });
};

/**
 * Cells whose value in `data` changed while being edited (the current value differs from the value before the first
 * edit). Cells whose current value equals the edited value (e.g. right after saving and refetching) and rows not in
 * `data` are left out
 */
export const conflictsOf = <T>(data: T[], edits: EditBuffer, rowIdOf: (row: T, index: number) => string, pathOf: (columnId: string) => string | undefined): EditConflicts => {
  const conflicts: EditConflicts = {};
  if (!Object.keys(edits).length) return conflicts;
  data.forEach((row, i) => {
    const rowId = rowIdOf(row, i);
    const rowEdits = edits[rowId];
    if (!rowEdits) return;
    const cells: Record<string, EditConflict> = {};
    for (const [columnId, { value, original }] of Object.entries(rowEdits)) {
      const path = pathOf(columnId);
      if (!path) continue;
      const current = getPath(row, path);
      if (!isEqualValue(current, original) && !isEqualValue(current, value)) cells[columnId] = { original, current };
    }
    if (Object.keys(cells).length) conflicts[rowId] = cells;
  });
  return conflicts;
};
