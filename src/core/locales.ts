import { createContext, createElement, useContext, type ReactElement, type ReactNode } from 'react';

// The grid's messages, language and time zone in one place (same design as DrawLocale in react-maplibre-draw).
// English and Japanese are bundled. For other languages, write the messages as data (e.g. loaded from JSON) and turn
// them into a locale with createGridLocale. Messages left out come from base (default: English).
// Pass it as <KazamapGrid locale>, or put a <GridLocaleProvider> at the app root (the prop takes precedence).
// Messages with values (GridMessage) can be a template, plural forms or a function. formatMessage turns them into strings

/** Values to fill in (`{n}` etc.) */
export type MessageVars = Record<string, string | number>;

/**
 * Plural forms (Intl.PluralRules categories; `other` is required). The count is the variable named by `by` (default: 'n').
 * e.g. `{ one: '{n} row', other: '{n} rows' }`, or `{ one, few, many, other }` for Russian
 */
export type PluralMessage = Partial<Record<Intl.LDMLPluralRule, string>> & { other: string; by?: string };

/** A message written as a function (to call an i18n library, or for grammar beyond plural forms). `lang` is the locale's language */
export type MessageFormatter = (vars: MessageVars, lang: string) => string;

/** A message with values: a template (`'{n} selected'`), plural forms or a function. All but functions can be JSON */
export type GridMessage = string | PluralMessage | MessageFormatter;

/** Widens a message with values to GridMessage (used in the definitions) */
const msg = (m: GridMessage): GridMessage => m;

export const GRID_MESSAGES_EN = {
  toolbar: {
    compact: 'Compact',
    comfortable: 'Comfortable',
    /** {shown}: filtered rows, {total}: all rows, {selected}: selected rows (every row count message receives all three) */
    rowCount: msg({ by: 'total', one: '{shown} / {total} row', other: '{shown} / {total} rows' }),
    /** When filtering on the server (the total is unknown). {n}: matching rows ({shown} and {total} have the same value) */
    matchedCount: msg({ one: '{n} row', other: '{n} rows' }),
    loading: 'Loading...',
    selectedCount: msg('{n} selected'),
    separator: ' · ',
    clearFilters: msg({ one: 'Clear filter ({n})', other: 'Clear filters ({n})' }),
    saveDefaults: '📌 Save as default',
    columnsPanel: 'Columns Panel',
  },
  column: {
    autoSizeHint: 'Double-click to fit the width',
    copySubLabel: 'Click to copy',
    sortHint: 'Click to sort',
    pinLeft: 'Pin to left',
    pinRight: 'Pin to right',
    unpin: 'Unpin',
    width: 'Width',
    widthUnit: 'px',
    apply: 'Apply',
    autoSize: 'Fit width',
    resetSize: 'Reset width',
    autoSizeAll: 'Fit all columns',
  },
  toolPanel: {
    title: 'Columns',
    search: 'Search columns...',
    showAll: 'Show all',
    hideAll: 'Hide all',
    reset: 'Reset',
    dragToReorder: 'Drag to reorder',
    moveUp: 'Move up',
    moveDown: 'Move down',
    /** Screen reader announcement after reordering. {name}: column name, {n}: position in the list (from 1) */
    moved: msg('Moved {name} to position {n}'),
    close: 'Close',
  },
  filter: {
    all: '(All)',
    none: '(None)',
    blank: '(Blank)',
    blankOnly: '(Blank) only',
    clear: 'Clear filter',
    /** Summary when filtering by substring */
    contains: msg('Contains "{text}"'),
    selectedCount: msg('{n} selected'),
    /** Summary when values are excluded from "all" in the value list (exclude) */
    excludedCount: msg('All but {n}'),
    text: 'Filter...',
    /** Input for operator: 'equals' */
    textEquals: 'Exact match...',
    clearText: 'Clear',
    allShapes: '(All shapes)',
    /** Accessible name of the filter row's inputs and buttons */
    label: msg('Filter {column}'),
  },
  distinct: {
    search: 'Search values...',
    searchOrEnter: 'Search, or type and press Enter',
    /** Button that filters by substring of the typed text */
    contains: msg('Contains "{text}"'),
    selectAll: 'Select all',
    deselectAll: 'Deselect all',
    selectMatched: 'Select all matches',
    deselectMatched: 'Deselect all matches',
    loading: 'Loading...',
    loadFailed: 'Could not load the values',
    retry: 'Retry',
    /** When filtering on the server without loadDistinctValues (lists only the values in the loaded rows) */
    partial: 'Only values in the loaded rows',
    noMatch: 'No matching values',
    more: msg('{n} more (narrow down by searching)'),
  },
  number: {
    eq: 'Equals',
    gte: 'Greater than or equal',
    lte: 'Less than or equal',
    gt: 'Greater than',
    lt: 'Less than',
    ne: 'Not equal',
    range: 'Between (inclusive)',
    blank: 'Blank (NULL)',
    /** {op}: name of the current operator */
    opHint: msg('{op} (click to switch, long-press for the list)'),
    placeholder: 'Number...',
    /** Title of the input for operators other than range */
    hint: 'You can also type ">9", ">=9", "<>9" or "1 to 9"',
    /** Separator in the range input (any of 〜 ~ .. – to is accepted when typing) */
    rangeSeparator: '~',
    rangePlaceholder: '100~500',
    rangeHint: 'min~max (either side may be left out)',
  },
  date: {
    from: 'From',
    to: 'To',
    reversed: 'Earlier than From',
    range: msg('{from} – {to}'),
    fromOnly: msg('{from} –'),
    toOnly: msg('– {to}'),
  },
  boolean: {
    true: 'true',
    false: 'false',
  },
  editor: {
    invalid: 'Invalid value',
    errors: {
      required: 'Cannot be empty',
      number: 'Enter a number',
      date: 'Enter a date (e.g. 2026-10-13)',
      dateNotExist: 'That date does not exist',
      option: 'Not in the list',
      boolean: 'Pick true or false',
    },
    discardHint: 'Press Esc to discard',
    /** Button shown for unparseable input; discards and closes */
    discard: 'Discard',
    setNull: 'Set to NULL',
    nullOption: '(NULL)',
    unset: '(Not set)',
  },
  tags: {
    notInList: 'Some tags are not in the list',
    tagNotInList: 'Not in the list',
    cannotBeEmpty: 'Cannot be empty',
    remove: msg('Remove {tag}'),
    pick: 'Pick from the list',
    placeholder: 'Type a tag and press Enter',
  },
  empty: {
    noColumns: 'No columns to show',
    showAllColumns: 'Show all columns',
    noRows: 'No data',
    noMatch: 'No rows match the filters',
  },
  dataSource: {
    /** Rows of a block that failed to load */
    loadFailed: 'Could not load these rows',
    retry: 'Retry',
  },
  selection: {
    selectAll: 'Select all filtered rows',
    selectRow: 'Select row',
  },
  rowActions: {
    /** Header of the row actions column (screen readers only) */
    header: 'Actions',
  },
  geometry: {
    cellHint: 'Click to show the map',
    cellHintEditable: 'Click to show the map, double-click to edit',
    /** When onGeometryFocus is set and the cell is not editable */
    cellHintFocus: 'Click to show the map, double-click to zoom the map to it',
    /** Button next to the cell that moves the map to the shape's extent */
    focus: 'Zoom the map to this shape',
    notGeoJson: 'Not GeoJSON, so it cannot be shown on the map',
    edit: 'Edit',
    close: 'Close',
    back: 'Back',
    notSingle: 'Cannot be combined into one geometry',
    empty: 'No shape',
    others: 'Other rows',
    othersNone: 'None',
    othersFiltered: 'Filtered rows',
    othersAll: 'All rows',
    othersCount: msg({ one: '{n} shape', other: '{n} shapes' }),
    othersLimited: msg({ one: 'First {n} shape', other: 'First {n} shapes' }),
    othersLimitedHint: 'Only the first shapes in row order are shown (otherShapesLimit)',
    viewport: '⛶ Full screen',
    grid: '⊡ In grid',
    cancel: 'Cancel',
    apply: 'Apply',
    replacing: 'The current value is not GeoJSON, so it will be replaced with what you draw',
    confirmTitle: 'Discard changes?',
    confirmBody: 'The changes to this shape have not been applied yet.',
    keepEditing: 'Keep editing',
    discard: 'Discard',
    applyAndClose: 'Apply and close',
  },
};

/** All messages (can be JSON unless messages with values are written as functions) */
export type GridMessages = typeof GRID_MESSAGES_EN;

export const GRID_MESSAGES_JA: GridMessages = {
  toolbar: {
    compact: 'Compact',
    comfortable: 'Comfortable',
    rowCount: '{shown} / {total} 行',
    matchedCount: '{n} 行',
    loading: '読み込み中...',
    selectedCount: '{n} 件選択',
    separator: ' ・ ',
    clearFilters: '絞り込みを解除（{n}）',
    saveDefaults: '📌 既定として保存',
    columnsPanel: 'Columns Panel',
  },
  column: {
    autoSizeHint: 'ダブルクリックで幅を自動調整',
    copySubLabel: 'クリックでコピー',
    sortHint: 'クリックで並べ替え',
    pinLeft: '左に固定',
    pinRight: '右に固定',
    unpin: '固定を解除',
    width: '幅',
    widthUnit: 'px',
    apply: '適用',
    autoSize: '幅を自動調整',
    resetSize: '既定の幅に戻す',
    autoSizeAll: 'すべての列の幅を自動調整',
  },
  toolPanel: {
    title: 'Columns',
    search: '列を検索...',
    showAll: 'すべて表示',
    hideAll: 'すべて非表示',
    reset: 'リセット',
    dragToReorder: 'ドラッグで並べ替え',
    moveUp: '上へ',
    moveDown: '下へ',
    moved: msg('{name} を {n} 番目へ移しました'),
    close: '閉じる',
  },
  filter: {
    all: '(すべて)',
    none: '(なし)',
    blank: '[空白]',
    blankOnly: '[空白]のみ',
    clear: '絞り込みを解除',
    contains: '"{text}" を含む',
    selectedCount: '{n} 件選択',
    excludedCount: '{n} 件を除く',
    text: '絞り込み...',
    textEquals: '完全一致...',
    clearText: 'クリア',
    allShapes: '(全図形)',
    label: '{column} の絞り込み',
  },
  distinct: {
    search: '値を検索...',
    searchOrEnter: '値を検索・入力して Enter',
    contains: '「{text}」を含む',
    selectAll: 'すべて選択',
    deselectAll: 'すべて解除',
    selectMatched: '一致をすべて選択',
    deselectMatched: '一致をすべて解除',
    loading: '読み込み中...',
    loadFailed: '一覧を取得できませんでした',
    retry: '再試行',
    partial: '読み込み済みの行にある値だけです',
    noMatch: '一致する値がありません',
    more: 'ほか {n} 件（検索で絞り込んでください）',
  },
  number: {
    eq: '等しい',
    gte: '以上',
    lte: '以下',
    gt: 'より大きい',
    lt: '未満',
    ne: '等しくない',
    range: '範囲（両端を含む）',
    blank: '空白（NULL）',
    opHint: '{op}（クリックで切り替え・長押しで一覧）',
    placeholder: '数値...',
    hint: '「>9」「>=9」「<>9」「1 to 9」とも書けます',
    rangeSeparator: '〜',
    rangePlaceholder: '100〜500',
    rangeHint: '下限〜上限（片側だけでもよい）',
  },
  date: {
    from: 'From',
    to: 'To',
    reversed: 'From より前の日付です',
    range: '{from}〜{to}',
    fromOnly: '{from}〜',
    toOnly: '〜{to}',
  },
  boolean: {
    true: 'true',
    false: 'false',
  },
  editor: {
    invalid: '値を解釈できません',
    errors: {
      required: '空にはできません',
      number: '数値で入力してください',
      date: '日付で入力してください（例: 2026-10-13）',
      dateNotExist: '存在しない日付です',
      option: '選択肢にありません',
      boolean: 'true か false を選んでください',
    },
    discardHint: 'Esc で破棄',
    discard: '破棄',
    setNull: 'NULL にする',
    nullOption: '(NULL)',
    unset: '(未設定)',
  },
  tags: {
    notInList: '一覧に無いタグがあります',
    tagNotInList: '一覧に無いタグです',
    cannotBeEmpty: '空にはできません',
    remove: '{tag} を削除',
    pick: '一覧から選ぶ',
    placeholder: 'タグを入力して Enter',
  },
  empty: {
    noColumns: '表示する列がありません',
    showAllColumns: 'すべての列を表示',
    noRows: 'データがありません',
    noMatch: '条件に一致する行がありません',
  },
  dataSource: {
    loadFailed: '読み込めませんでした',
    retry: '再試行',
  },
  selection: {
    selectAll: '絞り込み後の行をすべて選ぶ',
    selectRow: '行を選ぶ',
  },
  rowActions: {
    header: '操作',
  },
  geometry: {
    cellHint: 'クリックで地図を表示',
    cellHintEditable: 'クリックで地図を表示・ダブルクリックで編集',
    cellHintFocus: 'クリックで地図を表示・ダブルクリックで地図をこの範囲へ',
    focus: '地図でこの範囲へ',
    notGeoJson: 'GeoJSON ではないため地図に表示できません',
    edit: '編集',
    close: '閉じる',
    back: '戻る',
    notSingle: '1 つの図形にまとめられません',
    empty: '形なし',
    others: '他の行',
    othersNone: 'なし',
    othersFiltered: '絞り込み中の行',
    othersAll: '全行',
    othersCount: '{n} 件',
    othersLimited: '先頭 {n} 件',
    othersLimitedHint: '行の順に先頭の形だけを出しています（otherShapesLimit）',
    viewport: '⛶ 画面全体',
    grid: '⊡ グリッド内',
    cancel: 'キャンセル',
    apply: '適用',
    replacing: 'いまの値は GeoJSON ではないため、描いた形で置き換えます',
    confirmTitle: '変更を破棄しますか？',
    confirmBody: 'この形の変更はまだ適用されていません。',
    keepEditing: '編集を続ける',
    discard: '破棄',
    applyAndClose: '適用して閉じる',
  },
};

export interface GridLocale {
  /** Language (a BCP 47 tag such as "ja-JP" or "en"). Used for the sort order of values (value lists, tag suggestions) */
  lang: string;
  /**
   * Time zone for displaying dates and for day boundaries in date filters (an IANA name such as "Asia/Tokyo").
   * Defaults to the runtime's (browser's) time zone. Date-only values (YYYY-MM-DD) are that day regardless of time zone
   */
  timeZone?: string;
  messages: GridMessages;
}

/** Part of GridMessages (messages left out come from base) */
export type GridMessagesInput = { [K in keyof GridMessages]?: Partial<GridMessages[K]> };

/** Input for createGridLocale. Can be passed as loaded from JSON */
export interface GridLocaleInput {
  lang?: string;
  timeZone?: string;
  messages?: GridMessagesInput;
}

/** Merges messages over base (sections and entries left out come from base) */
export const mergeGridMessages = (messages: GridMessagesInput = {}, base: GridMessages = GRID_MESSAGES_EN): GridMessages =>
  Object.fromEntries(Object.entries(base).map(([k, part]) => [k, { ...part, ...messages[k as keyof GridMessages] }])) as GridMessages;

export const GRID_LOCALE_EN: GridLocale = { lang: 'en', messages: GRID_MESSAGES_EN };
export const GRID_LOCALE_JA: GridLocale = { lang: 'ja-JP', messages: GRID_MESSAGES_JA };

/** Creates a locale from a partial input (e.g. JSON) merged over base (default: English). `timeZone` overrides base's when given */
export const createGridLocale = (input: GridLocaleInput, base: GridLocale = GRID_LOCALE_EN): GridLocale => ({
  lang: input.lang ?? base.lang,
  timeZone: 'timeZone' in input ? input.timeZone : base.timeZone,
  messages: mergeGridMessages(input.messages, base.messages),
});

/**
 * Whether two locales have the same content (compares lang, timeZone and each message with ===).
 * So that locales recreated inline (`{ ...GRID_LOCALE_JA, timeZone }` or `createGridLocale(...)`) are treated as the same
 */
export const isSameGridLocale = (a: GridLocale, b: GridLocale): boolean => {
  if (a === b) return true;
  if (a.lang !== b.lang || a.timeZone !== b.timeZone) return false;
  if (a.messages === b.messages) return true;
  const sections = Object.keys(a.messages) as (keyof GridMessages)[];
  if (sections.length !== Object.keys(b.messages).length) return false;
  return sections.every(k => {
    const x = a.messages[k] as Record<string, unknown>;
    const y = b.messages[k] as Record<string, unknown> | undefined;
    if (x === y) return true;
    if (!y) return false;
    const keys = Object.keys(x);
    return keys.length === Object.keys(y).length && keys.every(key => x[key] === y[key]);
  });
};

const pluralRules = new Map<string, Intl.PluralRules>();

const pluralRulesOf = (lang: string) => {
  let r = pluralRules.get(lang);
  if (!r) pluralRules.set(lang, (r = new Intl.PluralRules(lang)));
  return r;
};

const numberFormats = new Map<string, Intl.NumberFormat>();

/** Formats a number by the conventions of lang (1,000,000 for en and ja). Also usable inside function messages */
export const formatNumber = (n: number, lang: string): string => {
  let f = numberFormats.get(lang);
  if (!f) numberFormats.set(lang, (f = new Intl.NumberFormat(lang)));
  return f.format(n);
};

/** Number variables are filled with the digit grouping of lang */
const fill = (template: string, vars: MessageVars, lang: string) =>
  template.replace(/\{(\w+)\}/g, (all, name: string) => {
    if (!(name in vars)) return all;
    const v = vars[name];
    return typeof v === 'number' ? formatNumber(v, lang) : v;
  });

/**
 * Turns a message into a string. Templates have `{name}` filled in (names missing from vars stay as is; numbers use
 * the digit grouping of lang), plural forms are picked by the rules of lang and then filled in, and functions are
 * called (numbers in vars are passed as is, so the function decides how to format them; formatNumber helps).
 * In custom cells and editors, pass the lang from useGridLocale()
 */
export const formatMessage = (message: GridMessage, vars: MessageVars, lang: string): string => {
  if (typeof message === 'function') return message(vars, lang);
  if (typeof message === 'string') return fill(message, vars, lang);
  const { by = 'n', ...forms } = message;
  return fill(forms[pluralRulesOf(lang).select(Number(vars[by]))] ?? forms.other, vars, lang);
};

const collators = new Map<string, Intl.Collator>();

/** Collator for a language (cached so it is not recreated) */
export const collatorOf = (lang: string): Intl.Collator => {
  let c = collators.get(lang);
  if (!c) collators.set(lang, (c = new Intl.Collator(lang)));
  return c;
};

/** Default locale (when there is neither a <GridLocaleProvider> nor a locale prop) */
export const DEFAULT_GRID_LOCALE = GRID_LOCALE_EN;

/** null: no <GridLocaleProvider> above */
export const GridLocaleContext = createContext<GridLocale | null>(null);

export interface GridLocaleProviderProps {
  locale: GridLocale;
  children?: ReactNode;
}

/** Locale for all grids (and standalone components) below. <KazamapGrid locale> takes precedence */
export function GridLocaleProvider({ locale, children }: GridLocaleProviderProps): ReactElement {
  return createElement(GridLocaleContext.Provider, { value: locale }, children);
}

/** Locale from the <GridLocaleProvider> above (inside a grid, the grid's locale). Also usable for messages in custom cells and editors */
export const useGridLocale = (): GridLocale => useContext(GridLocaleContext) ?? DEFAULT_GRID_LOCALE;
