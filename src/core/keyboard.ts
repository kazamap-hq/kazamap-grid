// Key bindings for keyboard navigation. Keys are written like "Mod+Home", "Shift+F10", "ArrowUp", "Space" (key sequences like "g g")

/** Actions available from the keyboard (rebind them with keyBindings) */
export type GridKeyAction =
  | 'moveUp'
  | 'moveDown'
  | 'moveLeft'
  | 'moveRight'
  /** First / last column of the row */
  | 'moveRowStart'
  | 'moveRowEnd'
  /** First / last row of the column */
  | 'moveTop'
  | 'moveBottom'
  /** First column of the first row / last column of the last row */
  | 'moveFirst'
  | 'moveLast'
  | 'pageUp'
  | 'pageDown'
  /**
   * Extend the cell range (selectionMode: 'cell'; moves the focused cell and makes a range from the cell before the
   * move, keeping the first cell as the anchor once a range exists; does nothing with 'row'). Same directions as the
   * move* / page* actions above
   */
  | 'extendUp'
  | 'extendDown'
  | 'extendLeft'
  | 'extendRight'
  | 'extendRowStart'
  | 'extendRowEnd'
  | 'extendTop'
  | 'extendBottom'
  | 'extendPageUp'
  | 'extendPageDown'
  /** Clear the cell range, leaving only the focused cell (selectionMode: 'cell'; without a range it does nothing and does not consume the key) */
  | 'clearRange'
  /** Next / previous cell (wraps to the next / previous row at a row end; focus leaves the grid at the grid's ends) */
  | 'nextCell'
  | 'prevCell'
  /** Edit the cell (for a non-editable geometry cell, zooms the map to it; same as double click) */
  | 'edit'
  /**
   * Clear the cell (editable cells only: an empty string or empty array with allowEmpty, otherwise NULL if nullable,
   * otherwise nothing; the same as committing an empty editor).
   * With a cell range selected (selectionMode: 'cell'), clears all cells in the range (skipping cells that cannot be
   * edited or cleared; does nothing if the range spans rows not loaded yet)
   */
  | 'clearCell'
  /** Toggle an editable boolean cell (same as clicking; on such a cell it takes precedence over toggleSelect on the same key) */
  | 'toggleValue'
  /** Select / deselect the row (when rowSelection is set) */
  | 'toggleSelect'
  /** Select / deselect rows from the last selected row to this one (rowSelection: 'multiple'; same as Shift+click) */
  | 'selectRange'
  /** Open the row actions menu (same as right-clicking the row) */
  | 'openRowMenu'
  /**
   * Copy the cell's text to the clipboard (the plugin's toCopyText, else toText, else the value as a string; NULL is an
   * empty string). With a cell range selected (selectionMode: 'cell'), copies the range as TSV. When text is selected,
   * the browser's own copy is left alone
   */
  | 'copyCell'
  /**
   * Undo the last write (one batch such as committing a cell, Delete on a range, or a paste), regardless of
   * selectionMode. Skips cells whose value changed after the write, rows not loaded, and cells not editable now. Moves
   * focus to the restored cells (with 'cell', the restored area becomes the range)
   */
  | 'undo'
  /** Redo what undo reverted (a new write clears the redo history) */
  | 'redo';

/**
 * Key syntax: modifiers (Ctrl, Alt, Shift, Meta, Mod) joined with +, followed by a KeyboardEvent.key (ArrowUp, Enter,
 * F2, Delete, a, etc.; Space for the space bar).
 * Mod is Meta (⌘) on Mac and Ctrl elsewhere. A key matches only when exactly the written modifiers are pressed
 * ("Enter" does not match Shift+Enter).
 * Single-character keys are written as the character typed ("j", "G", "$", "0"). Uppercase letters and symbols need
 * no Shift ("G" is Shift+g).
 * Key sequences (vim's gg, dd) are separated by spaces ("g g", "Ctrl+x Ctrl+s"). Each key must follow the previous
 * one within KEY_SEQUENCE_TIMEOUT (1 second).
 * If a single key is bound that is also the first key of a sequence ("g g" and "g"), the grid waits for the next key,
 * so the single-key binding never fires
 */
export type GridKey = string;

/** Keys per action (an array for several). false disables the action. Actions left out keep their defaults */
export type GridKeyBindings = Partial<Record<GridKeyAction, GridKey | GridKey[] | false>>;

export const DEFAULT_KEY_BINDINGS: Record<GridKeyAction, GridKey[]> = {
  moveUp: ['ArrowUp'],
  moveDown: ['ArrowDown'],
  moveLeft: ['ArrowLeft'],
  moveRight: ['ArrowRight'],
  moveRowStart: ['Home', 'Mod+ArrowLeft'],
  moveRowEnd: ['End', 'Mod+ArrowRight'],
  moveTop: ['Mod+ArrowUp'],
  moveBottom: ['Mod+ArrowDown'],
  moveFirst: ['Mod+Home'],
  moveLast: ['Mod+End'],
  pageUp: ['PageUp'],
  pageDown: ['PageDown'],
  extendUp: ['Shift+ArrowUp'],
  extendDown: ['Shift+ArrowDown'],
  extendLeft: ['Shift+ArrowLeft'],
  extendRight: ['Shift+ArrowRight'],
  extendRowStart: ['Shift+Home', 'Mod+Shift+ArrowLeft'],
  extendRowEnd: ['Shift+End', 'Mod+Shift+ArrowRight'],
  extendTop: ['Mod+Shift+ArrowUp'],
  extendBottom: ['Mod+Shift+ArrowDown'],
  extendPageUp: ['Shift+PageUp'],
  extendPageDown: ['Shift+PageDown'],
  clearRange: ['Escape'],
  nextCell: ['Tab'],
  prevCell: ['Shift+Tab'],
  edit: ['Enter', 'F2'],
  // The delete key on Mac keyboards is Backspace
  clearCell: ['Delete', 'Backspace'],
  toggleValue: ['Space'],
  toggleSelect: ['Space'],
  selectRange: ['Shift+Space'],
  // The menu key and Shift+F10 on Windows, Control+Return on Mac
  openRowMenu: ['ContextMenu', 'Shift+F10', 'Ctrl+Enter'],
  copyCell: ['Mod+c'],
  undo: ['Mod+z'],
  redo: ['Mod+Shift+z', 'Mod+y'],
};

const withDefaults = (extra: Partial<Record<GridKeyAction, GridKey[]>>): GridKeyBindings =>
  Object.fromEntries((Object.keys(DEFAULT_KEY_BINDINGS) as GridKeyAction[]).map(a => [a, [...DEFAULT_KEY_BINDINGS[a], ...(extra[a] ?? [])]]));

/**
 * The default keys plus vim keys (pass to keyBindings): h j k l, 0 ^ $, gg G, Ctrl+d / Ctrl+u / Ctrl+f / Ctrl+b
 * (pages), w b (next / previous cell), i a (edit), v (select the row).
 * On Windows this takes browser shortcuts such as Ctrl+F (find), Ctrl+D, and Ctrl+U while the grid has focus
 */
export const VIM_KEY_BINDINGS: GridKeyBindings = withDefaults({
  moveLeft: ['h'],
  moveDown: ['j'],
  moveUp: ['k'],
  moveRight: ['l'],
  moveRowStart: ['0', '^'],
  moveRowEnd: ['$'],
  moveTop: ['g g'],
  moveBottom: ['G'],
  pageDown: ['Ctrl+d', 'Ctrl+f'],
  pageUp: ['Ctrl+u', 'Ctrl+b'],
  nextCell: ['w'],
  prevCell: ['b'],
  edit: ['i', 'a'],
  toggleSelect: ['v'],
  selectRange: ['V'],
});

/**
 * The default keys plus Emacs keys (as in macOS text input): Ctrl+n / p / f / b (down, up, right, left), Ctrl+a / e
 * (first / last column of the row), Ctrl+v / Alt+v (pages). Intended for Mac (on Windows the browser takes Ctrl+N and
 * Ctrl+P first)
 */
export const EMACS_KEY_BINDINGS: GridKeyBindings = withDefaults({
  moveDown: ['Ctrl+n'],
  moveUp: ['Ctrl+p'],
  moveRight: ['Ctrl+f'],
  moveLeft: ['Ctrl+b'],
  moveRowStart: ['Ctrl+a'],
  moveRowEnd: ['Ctrl+e'],
  pageDown: ['Ctrl+v'],
  pageUp: ['Alt+v'],
});

/** Merges key bindings (keys for the same action are combined; false removes the keys so far). Example: mergeKeyBindings(VIM_KEY_BINDINGS, { edit: ['e'] }) */
export const mergeKeyBindings = (...bindings: (GridKeyBindings | undefined)[]): GridKeyBindings => {
  const res: GridKeyBindings = {};
  for (const b of bindings) {
    for (const [action, keys] of Object.entries(b ?? {}) as [GridKeyAction, GridKey | GridKey[] | false][]) {
      const prev = res[action];
      res[action] = keys === false ? false : [...(Array.isArray(prev) ? prev : prev ? [prev] : []), ...(Array.isArray(keys) ? keys : [keys])];
    }
  }
  return res;
};

export const isMac = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

interface ParsedKey {
  key: string;
  /** For a single-character key written without Shift: the typed character itself (case-sensitive, Shift ignored) */
  char?: string;
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  meta: boolean;
}

const parseKey = (text: GridKey, mac: boolean): ParsedKey => {
  // A trailing + is the key itself ("Ctrl++")
  const parts = text.split('+').map(p => p.trim());
  const last = text.trimEnd().endsWith('+') ? '+' : parts[parts.length - 1];
  const mods = new Set(parts.slice(0, last === '+' ? -2 : -1).map(p => p.toLowerCase()));
  const mod = mods.has('mod');
  return {
    key: last.toLowerCase() === 'space' ? ' ' : last.toLowerCase(),
    char: last.length === 1 && !mods.has('shift') ? last : undefined,
    ctrl: mods.has('ctrl') || mods.has('control') || (mod && !mac),
    alt: mods.has('alt') || mods.has('option'),
    shift: mods.has('shift'),
    meta: mods.has('meta') || mods.has('cmd') || mods.has('command') || (mod && mac),
  };
};

/** Splits a key sequence on spaces. Spaces around + are not separators ("Ctrl + c") */
const splitKeys = (text: GridKey) => text.trim().replace(/\s+\+/g, '+').replace(/\+\s+/g, '+').split(/\s+/);

type KeyEventLike = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'> & { code?: string };

const matches = (p: ParsedKey, e: KeyEventLike) => {
  if (p.ctrl !== e.ctrlKey || p.alt !== e.altKey || p.meta !== e.metaKey) return false;
  // Option+letter on Mac types another character (√ etc.), so letters with Alt are compared by physical key
  if (p.alt && /^[a-z]$/.test(p.key) && e.code === `Key${p.key.toUpperCase()}`) return p.shift === e.shiftKey;
  // With modifiers the character may not change (e.g. Ctrl+Shift does not always give uppercase), so Shift is compared too
  if (p.char !== undefined && !p.ctrl && !p.alt && !p.meta) return p.char === e.key;
  return p.key === e.key.toLowerCase() && p.shift === e.shiftKey;
};

/** Whether the pressed key matches any of `key` (one or an array). Never matches a sequence ("g g"), since no key history is kept */
export const matchesKey = (key: GridKey | GridKey[] | undefined, e: KeyEventLike, mac = isMac()) =>
  key !== undefined && (Array.isArray(key) ? key : [key]).some(k => matches(parseKey(k, mac), e));

/** Keys per action with keyBindings applied over the defaults (disabled actions are left out) */
export const keyBindingEntries = (custom: GridKeyBindings | undefined): [GridKeyAction, GridKey[]][] =>
  (Object.keys(DEFAULT_KEY_BINDINGS) as GridKeyAction[]).flatMap(action => {
    const keys = custom?.[action] ?? DEFAULT_KEY_BINDINGS[action];
    return keys === false ? [] : [[action, Array.isArray(keys) ? keys : [keys]] as [GridKeyAction, GridKey[]]];
  });

/** How long to wait for the next key of a sequence (ms; the same as vim's default timeoutlen) */
export const KEY_SEQUENCE_TIMEOUT = 1000;

const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'CapsLock']);

/** Whether the end of the pressed keys matches `seq`. 'prefix' means a partial match (waiting for the next key) */
const matchSequence = (seq: ParsedKey[], pressed: KeyEventLike[]): 'full' | 'prefix' | undefined => {
  const tailMatches = (n: number) => pressed.length >= n && seq.slice(0, n).every((p, i) => matches(p, pressed[pressed.length - n + i]));
  if (tailMatches(seq.length)) return 'full';
  for (let n = seq.length - 1; n > 0; n--) if (tailMatches(n)) return 'prefix';
  return undefined;
};

export interface KeyResolution<T> {
  /** Fully matched items (all of them when several share a key; e.g. Space: toggleValue on a boolean cell, toggleSelect elsewhere) */
  matched: T[];
  /** In the middle of a sequence (waiting for the next key; the key counts as handled by the grid) */
  pending: boolean;
}

/**
 * Remembers pressed keys and looks up the bindings (single keys or sequences) that match.
 * Returns a fully matched sequence if any, waits on a partial match, and otherwise returns single-key bindings
 */
export const createKeyTracker = (mac = isMac(), timeout = KEY_SEQUENCE_TIMEOUT) => {
  let pressed: KeyEventLike[] = [];
  let pressedAt = 0;
  const parsed = new Map<GridKey, ParsedKey[]>();
  const parse = (text: GridKey) => {
    let seq = parsed.get(text);
    if (!seq) parsed.set(text, (seq = splitKeys(text).map(k => parseKey(k, mac))));
    return seq;
  };
  return <T>(e: KeyEventLike, entries: Iterable<readonly [T, GridKey | GridKey[] | undefined]>, now = Date.now()): KeyResolution<T> => {
    // A modifier alone does not break a sequence (e.g. "g", then Shift, then "G")
    if (MODIFIER_KEYS.has(e.key)) return { matched: [], pending: false };
    if (now - pressedAt > timeout) pressed = [];
    pressedAt = now;
    pressed.push({ key: e.key, code: e.code, ctrlKey: e.ctrlKey, altKey: e.altKey, shiftKey: e.shiftKey, metaKey: e.metaKey });
    const full: [T, number][] = [];
    let prefix = false;
    for (const [item, keys] of entries) {
      for (const text of keys === undefined ? [] : Array.isArray(keys) ? keys : [keys]) {
        const seq = parse(text);
        const m = matchSequence(seq, pressed);
        if (m === 'full') full.push([item, seq.length]);
        else if (m === 'prefix') prefix = true;
      }
    }
    const longest = Math.max(0, ...full.map(([, n]) => n));
    if (longest <= 1 && prefix) return { matched: [], pending: true };
    pressed = [];
    return { matched: full.filter(([, n]) => n === longest).map(([item]) => item), pending: false };
  };
};

const KEY_LABELS: Record<string, string> = {
  ' ': 'Space',
  arrowup: '↑',
  arrowdown: '↓',
  arrowleft: '←',
  arrowright: '→',
  enter: 'Enter',
  delete: 'Del',
  backspace: '⌫',
  escape: 'Esc',
};

const formatOne = (p: ParsedKey, mac: boolean) => {
  const key = KEY_LABELS[p.key] ?? (p.key.length === 1 ? p.key.toUpperCase() : p.key.charAt(0).toUpperCase() + p.key.slice(1));
  return mac
    ? `${p.ctrl ? '⌃' : ''}${p.alt ? '⌥' : ''}${p.shift ? '⇧' : ''}${p.meta ? '⌘' : ''}${key}`
    : `${p.ctrl ? 'Ctrl+' : ''}${p.alt ? 'Alt+' : ''}${p.shift ? 'Shift+' : ''}${p.meta ? 'Meta+' : ''}${key}`;
};

/** Key label for menus (⌃⌥⇧⌘ on Mac, Ctrl+Alt+Shift+ elsewhere; sequences separated by spaces) */
export const formatKey = (text: GridKey, mac = isMac()) =>
  splitKeys(text)
    .map(k => formatOne(parseKey(k, mac), mac))
    .join(' ');
