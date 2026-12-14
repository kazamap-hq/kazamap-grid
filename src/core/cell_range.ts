// Cell ranges for selectionMode: 'cell'

/** Row and column bounds of a range (rows are keyboard navigation row indexes, columns are positions excluding the selection and actions columns; both inclusive) */
export interface CellRangeBounds {
  rowLo: number;
  rowHi: number;
  colLo: number;
  colHi: number;
}

/** Makes a range from two cell positions. null if either is not found (-1) or both are the same cell */
export const rangeBoundsOf = (anchorRow: number, anchorCol: number, focusRow: number, focusCol: number): CellRangeBounds | null => {
  if (anchorRow < 0 || anchorCol < 0 || focusRow < 0 || focusCol < 0) return null;
  if (anchorRow === focusRow && anchorCol === focusCol) return null;
  return {
    rowLo: Math.min(anchorRow, focusRow),
    rowHi: Math.max(anchorRow, focusRow),
    colLo: Math.min(anchorCol, focusCol),
    colHi: Math.max(anchorCol, focusCol),
  };
};

/** One TSV field. Quoted with " when it contains a tab, newline, or ", with " escaped as "" (pastable into Excel and spreadsheets) */
const tsvField = (text: string) => (/[\t\n\r"]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text);

/** Rows of strings → TSV (rows separated by \n) */
export const toTsv = (rows: string[][]) => rows.map(r => r.map(tsvField).join('\t')).join('\n');

/**
 * TSV → rows of strings (the inverse of toTsv; also reads copies from Excel and spreadsheets).
 * A field starting with " runs to the next lone ", with tabs, newlines, and "" inside restored. \r\n and \r are read
 * as \n. One trailing newline is dropped (Excel adds one when copying)
 */
export const fromTsv = (text: string): string[][] => {
  const s = text.replace(/\r\n?/g, '\n').replace(/\n$/, '');
  const rows: string[][] = [[]];
  const sep = /[\t\n]/g;
  let i = 0;
  for (;;) {
    let field: string | undefined;
    let next = i;
    if (s[i] === '"') {
      // Find the next lone " ("" is a " inside the field)
      let j = i + 1;
      let quoted = '';
      while (j < s.length) {
        if (s[j] !== '"') quoted += s[j++];
        else if (s[j + 1] === '"') {
          quoted += '"';
          j += 2;
        } else break;
      }
      // Quoted only when the closing " is followed by a separator (tab, newline, or end); otherwise a plain field starting with "
      if (j < s.length && (j + 1 === s.length || s[j + 1] === '\t' || s[j + 1] === '\n')) {
        field = quoted;
        next = j + 1;
      }
    }
    if (field === undefined) {
      sep.lastIndex = i;
      next = sep.exec(s)?.index ?? s.length;
      field = s.slice(i, next);
    }
    rows[rows.length - 1].push(field);
    if (next >= s.length) break;
    if (s[next] === '\n') rows.push([]);
    i = next + 1;
  }
  return rows;
};
