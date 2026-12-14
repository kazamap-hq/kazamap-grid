// Turns clipboard text into cell values for pasting (Mod+V) with selectionMode: 'cell'
import type { KazamapColumnDef } from '../types';
import type { CellHandler } from './plugins';
import { editKindOf, fromDraft, type DraftError } from './cell_value';
import { booleanLabelsOf, writeBoolean } from './boolean';
import type { GridMessages } from './locales';

/** Why a value could not be pasted. DraftError is the same as in the editor (editor.errors in locales); 'invalid' means the plugin's fromCopyText could not read it */
export type PasteValueError = DraftError | 'invalid' | 'unsupported';

export type PasteValueResult = { value: unknown; error?: undefined } | { value?: undefined; error: PasteValueError };

/** Text accepted for a boolean column (true / false, the column's `booleanValues` as text, or the labels; case-insensitive) */
const booleanOf = (text: string, column: KazamapColumnDef<any>, m: GridMessages): boolean | undefined => {
  const t = text.trim().toLowerCase();
  const labels = booleanLabelsOf(column, m);
  const v = column.booleanValues;
  const words = (b: boolean) => [String(b), v ? String(b ? v.true : v.false) : undefined, labels[b ? 'true' : 'false']];
  for (const b of [true, false]) if (words(b).some(w => w !== undefined && w.trim().toLowerCase() === t)) return b;
  return undefined;
};

/**
 * Pasted text → cell value. Uses the plugin's fromCopyText if there is one, otherwise the same rules as committing the
 * editor (fromDraft). Columns whose value cannot be made from text (geometry, or a plugin editor without fromCopyText)
 * give error: 'unsupported'
 */
export const pasteValueOf = (text: string, column: KazamapColumnDef<any>, handler: CellHandler | undefined, m: GridMessages): PasteValueResult => {
  if (handler?.fromCopyText) {
    const res = handler.fromCopyText(text, column);
    return res ? { value: res.value } : { error: 'invalid' };
  }
  if (column.dataType === 'geometry' || handler?.editor) return { error: 'unsupported' };
  const kind = editKindOf(column.dataType);
  const rules = {
    options: column.options ?? (typeof column.floatingFilter === 'object' ? column.floatingFilter.options : undefined) ?? [],
    nullable: column.nullable,
    allowEmpty: column.allowEmpty,
  };
  if (kind === 'boolean') {
    if (text.trim() === '') return fromDraft(kind, '', rules);
    const b = booleanOf(text, column, m);
    return b === undefined ? { error: 'boolean' } : { value: writeBoolean(b, column) };
  }
  return fromDraft(kind, text, rules);
};
