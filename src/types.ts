import type { ComponentType, ReactNode, CSSProperties, Ref, KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent } from 'react';
import type { ColumnDef as TanStackColumnDef, ColumnFiltersState, FilterFn, SortingState, Table } from '@tanstack/react-table';
import type { GridLocale } from './core/locales';
import type { GridKey, GridKeyBindings } from './core/keyboard';
import type { DraftError } from './core/cell_value';

export type GridDensity = 'compact' | 'comfortable';

/**
 * 'sheet': a dense spreadsheet (fixed row height).
 * 'entity': a list for admin screens (rows grow from a minimum height to fit their content; two-line cells; row actions shown on hover)
 */
export type GridMode = 'sheet' | 'entity';

/** A row action (rowActions). Shown as a button in a column pinned to the right, and in the row's context menu */
export interface GridRowAction<TData> {
  id: string;
  /** Button text (with `icon`, used as the tooltip and accessible name) */
  label: string;
  icon?: ReactNode;
  onClick: (row: TData, rowId: string) => void;
  /** Shows it in red (for delete and the like) */
  danger?: boolean;
  /** Hides it for that row */
  hidden?: (row: TData) => boolean;
  disabled?: (row: TData) => boolean;
  /**
   * Key for this action ("Delete", "Mod+E" etc.; see `GridKey`). Runs on the row of the focused cell.
   * Takes precedence over a built-in action (keyBindings) bound to the same key. The key is shown in the row's context menu
   */
  shortcut?: GridKey | GridKey[];
  /** Shows it only in the row's context menu, not as a button in the column (default: false; if every action is menuOnly, no actions column is added) */
  menuOnly?: boolean;
}

/**
 * An item added to a column header's context menu (an action of your own). Listed above the grid's items (pin, width),
 * separated by a divider. Shaped like GridRowAction
 */
export interface GridHeaderMenuAction {
  id: string;
  label: string;
  icon?: ReactNode;
  /** `columnId` is the column's id. Called after the menu closes (opening a dialog is fine) */
  onClick: (columnId: string) => void;
  /** Shows it in red (for delete and the like) */
  danger?: boolean;
  /** Hides it for that column */
  hidden?: (columnId: string) => boolean;
  disabled?: (columnId: string) => boolean;
}

/** `list` is an array of strings (tags etc.) */
export type ColumnDataType = 'string' | 'number' | 'enum' | 'badge' | 'date' | 'geometry' | 'boolean' | 'list' | 'custom';

/**
 * Input type of the floating filter (floatingFilter.operator).
 * contains, equals: a text input (substring or exact match, case-insensitive). A string column also stops using the value list.
 * equals, gte, lte, between: the initial operator of a number column (= ≥ ≤ range).
 * in: pick from the values present in the data (same as `distinct: true`; not for geometry columns)
 */
export type FilterOperator = 'contains' | 'equals' | 'gte' | 'lte' | 'between' | 'in';

/** Tag colors (value → CSS color). Values without a color get one automatically */
export type ChipColors = Record<string, string> | ((value: string) => string | undefined);

export interface DistinctValue {
  /** null means blank */
  value: unknown;
  count?: number;
}

export interface LoadDistinctValuesParams {
  columnId: string;
  /** Text in the value list's search box */
  search: string;
  /** Filters of the other columns (not this column's own). Always empty with distinctFilters: 'none' */
  filters: ColumnFiltersState;
  signal: AbortSignal;
}

export type LoadDistinctValues = (params: LoadDistinctValuesParams) => Promise<DistinctValue[]>;

/**
 * Whether to pass the other columns' filters when loading a distinct value list.
 * 'others': pass them (values and counts from the rows filtered by the other columns, as when the list is built from local data).
 * 'none': don't (values of all rows; for when filtering by unindexed columns is slow, or to cache the list on the server)
 */
export type DistinctFilterScope = 'others' | 'none';

export interface FloatingFilterConfig {
  /** false hides this column's floating filter (same as `floatingFilter: false`, but keeps the config for toggling) */
  enabled?: boolean;
  operator?: FilterOperator;
  options?: string[]; // Choices for enum and badge
  placeholder?: string;
  /** Delay before text, number and date input is applied (default: 250). Enter applies it immediately */
  debounceMs?: number;
  /**
   * Filters a date column down to the minute (default: false, by day).
   * The inputs become date-time, and the filter value's from / to are YYYY-MM-DDTHH:mm (time in the locale's time zone)
   */
  withTime?: boolean;
  /**
   * Makes the filter a pick list of the values present in the data (always the case for string and list columns, and
   * for enum / badge columns without options). The list is built from the rows filtered by the other columns
   */
  distinct?: boolean;
  /** For string columns, allows only picking from the list (no substring filter on typed text) */
  disableFree?: boolean;
  /** For list columns, whether to keep rows containing any of the picked values or all of them (default: 'any') */
  match?: 'any' | 'all';
  /**
   * Loads the distinct value list instead of building it from the data (when the data lives on the server). Called when
   * the list opens and whenever the search text changes. Falls back to the grid's loadDistinctValues
   */
  loadDistinctValues?: LoadDistinctValues;
  /** Whether to pass the other columns' filters when loading (falls back to the grid's distinctFilters) */
  distinctFilters?: DistinctFilterScope;
}

/**
 * ColumnDef extended by kazamap-grid
 */
export type KazamapColumnDef<TData, TValue = any> = TanStackColumnDef<TData, TValue> & {
  /** Semantic type of the data (can also be a custom type handled by a plugin) */
  dataType?: ColumnDataType | (string & {});
  /** Whether cells can be edited inline (default: false). Only columns with `accessorKey` can be edited, since the value is written back to it */
  editable?: boolean | ((row: TData) => boolean);
  /** Whether editing can set NULL (default: false). If true, committing an empty input sets NULL */
  nullable?: boolean;
  /**
   * For nullable columns, whether the editor shows a "NULL" button (default: true).
   * If false, there is no button (Delete / Backspace set NULL).
   * Text columns then get an empty string only when a NULL cell is edited and Enter is pressed with nothing typed
   * (emptying a cell that has a value and committing sets NULL)
   */
  enableNullButton?: boolean;
  /** For string and list columns, emptying sets an empty string / empty array instead of NULL (default: false; when false and not nullable, the value cannot be emptied) */
  allowEmpty?: boolean;
  /** Choices for enum / badge (falls back to floatingFilter.options) */
  options?: string[];
  /** Tag colors for badge and list */
  colors?: ChipColors;
  /** Allows only the values in options (editing a list cannot commit tags not in the list; the filter's free text input is removed too) */
  disableFree?: boolean;
  /**
   * Display of date columns (default: YYYY-MM-DD if the time is 0:00, otherwise YYYY-MM-DD HH:mm; both in locale.timeZone).
   * `locale` is the grid's locale (e.g. `d => d.toLocaleString(locale.lang, { timeZone: locale.timeZone })`)
   */
  formatDate?: (d: Date, locale: GridLocale) => string;
  /**
   * How a boolean column stores its values (default: `{ true: true, false: false }`). e.g. `{ true: 1, false: 0 }`, `{ true: 'true', false: 'false' }`.
   * Display, filtering and editing read these values as true / false (compared with ===), and edited values are written back in this form.
   * The filter value (BooleanFilterValue) is true / false whatever the storage
   */
  booleanValues?: { true: unknown; false: unknown };
  /** Labels for a boolean column's filter and editor (default: the locale's messages.boolean) */
  booleanLabels?: { true?: string; false?: string };
  /**
   * Renders NULL cells too (default: false for columns with `cell`, where the grid shows NULL; columns without `cell` use the plugin's renderNull).
   * If true, columns with `cell` also get null passed to `cell`. For columns without `cell`, this takes precedence over the plugin's renderNull
   */
  renderNull?: boolean;
  /** Floating filter settings */
  floatingFilter?: boolean | FloatingFilterConfig;
  /** Hides the column from the Columns Tool Panel */
  hideInToolPanel?: boolean;
  /** Side the column is pinned to by default (initialColumnState.pinning wins if present) */
  pinned?: 'left' | 'right';
  /**
   * Second line of the cell (e.g. an email under a name, in a lighter color). Rendered only with mode: 'entity'
   * (sheet rows are one line high). The first line is the usual cell (`cell` or the plugin)
   */
  secondary?: (row: TData) => ReactNode;
  /**
   * Wraps long text and grows the row (default: false, truncated with … on one line). Only with mode: 'entity' (sheet rows have a fixed height).
   * List tags wrap too. Line breaks in the text are shown as is, and the editor becomes a multi-line input
   */
  wrap?: boolean;
  /**
   * Small sub-label under the header (a database column name, a unit etc.). Clicking it copies it to the clipboard.
   * Can also be set on column group headers. The column's name (Columns Tool Panel, filter labels) stays `header`
   */
  headerSubLabel?: string;
  /** Custom header style */
  headerStyle?: CSSProperties;
  /** Custom cell style */
  cellStyle?: CSSProperties;
};

export interface CellValueChangeParams<TData> {
  rowId: string;
  columnId: string;
  oldValue: any;
  newValue: any;
  /** The original row passed in `data` (without edits applied) */
  row: TData;
}

/** A pending edit of one cell. `original` is the value at the first edit (used to drop the edit when the value is changed back) */
export interface CellEdit {
  value: unknown;
  original: unknown;
}

/** Pending edits (row id → column id → edit). Saving and discarding are up to you */
export type EditBuffer = Record<string, Record<string, CellEdit>>;

/** An edit conflict. `original` is the value at the first edit, `current` is the value now in `data` */
export interface EditConflict {
  original: unknown;
  current: unknown;
}

/** Conflicting cells (row id → column id → conflict). Returned by conflictsOf */
export type EditConflicts = Record<string, Record<string, EditConflict>>;

export interface CellRenderContext<TData> {
  /** Value to display (with pending edits applied) */
  value: unknown;
  /** The original row passed in `data` */
  row: TData;
  column: KazamapColumnDef<TData>;
  columnId: string;
  editable: boolean;
  startEdit: () => void;
  /** Commits a value without opening the editor (e.g. a boolean checkbox). Does nothing unless editable */
  commitValue: (value: unknown) => void;
  /** TanStack's default rendering (columnDef.cell; the plain value if the column has no `cell`) */
  renderDefault: () => ReactNode;
  /** Moves the map to this cell's shape (only for geometry columns with onGeometryFocus set and a value) */
  focusGeometry?: () => void;
}

/** Passed to onGeometryFocus */
export interface GeometryFocusEvent<TData> {
  /** The cell's value (with pending edits applied; may not be GeoJSON) */
  value: unknown;
  rowId: string;
  columnId: string;
  /** The original row passed in `data` */
  row: TData;
}

export interface ColumnValue {
  rowId: string;
  value: unknown;
}

export interface CellEditorProps<TData> {
  value: unknown;
  rowId: string;
  row: TData;
  column: KazamapColumnDef<TData>;
  columnId: string;
  /** The column header (the column id if the header is not a string) */
  title: string;
  /** Multi-line input (wrap columns with mode: 'entity'; Enter commits, Shift+Enter inserts a line break) */
  multiline?: boolean;
  /** Commits. Does nothing if the value is unchanged */
  onCommit: (value: unknown) => void;
  onCancel: () => void;
  /** The grid's outer element (where editors with editorPlacement: 'grid' are overlaid) */
  gridElement: HTMLElement | null;
  /** Values of this column in each row (with pending edits applied). 'filtered' is the rows after filtering and sorting, 'all' is every row */
  getColumnValues: (scope: 'filtered' | 'all') => ColumnValue[];
}

/** Measures text width (for column auto-sizing). Anything not set in `style` uses the cell font */
export type MeasureText = (text: string, style?: { fontSize?: string; fontWeight?: string | number; fontFamily?: string }) => number;

/**
 * A plugin that replaces the rendering and editing for some dataTypes. For the same dataType, a later plugin overrides
 * an earlier one item by item
 */
export interface KazamapGridPlugin {
  name: string;
  dataTypes: string[];
  /** Renders cells. Not used for columns with `cell` (filters, the editor, toText etc. still come from the plugin) */
  renderCell?: (ctx: CellRenderContext<any>) => ReactNode;
  /** Renders NULL cells with renderCell too (default: false; the grid shows NULL) */
  renderNull?: boolean;
  editor?: ComponentType<CellEditorProps<any>>;
  /**
   * 'cell': overlaid on the cell (default). 'grid': rendered at the top level of the grid (stays when virtual scrolling removes the row)
   */
  editorPlacement?: 'cell' | 'grid';
  /** Text measured for column auto-sizing (also used to pick the longest rows) */
  toText?: (value: unknown, column: KazamapColumnDef<any>) => string;
  /** Text put on the clipboard when copying a cell (copyCell) (default: toText, or the value as a string). Not called for NULL cells (an empty string is copied) */
  toCopyText?: (value: unknown, column: KazamapColumnDef<any>) => string;
  /**
   * Turns one clipboard value (text) into a cell value when pasting (Mod+V with selectionMode: 'cell'). Return undefined
   * if it cannot be read (the cell is skipped and reported via onPasteError).
   * Without it, text is read by the same rules as committing in the editor, except that geometry columns and columns of
   * plugins that replace the editor are not pasted ('unsupported')
   */
  fromCopyText?: (text: string, column: KazamapColumnDef<any>) => { value: unknown } | undefined;
  /**
   * Width of the cell content for column auto-sizing (px, excluding cell padding). For content with padding around the
   * text, such as tags and badges. Without it, the width of toText's text is used. `measure(text)` uses the cell font
   * (for a different font, as in chips: `measure(text, { fontSize: '10px', fontWeight: 700 })`)
   */
  measureWidth?: (value: unknown, column: KazamapColumnDef<any>, measure: MeasureText) => number;
  /** Used when the column has no filterFn */
  filterFn?: FilterFn<any>;
}

/**
 * Theme tokens (written to the grid's outer element as CSS variables)
 */
export interface GridTheme {
  background?: string;
  headerBackground?: string;
  headerText?: string;
  textColor?: string;
  borderColor?: string;
  rowBorderColor?: string;
  rowHoverBackground?: string;
  selectedRowBackground?: string;
  accentColor?: string;
  fontSize?: string;
  /** Horizontal padding of cells and headers (--kz-grid-cell-padding-x; default: 12px) */
  cellPaddingX?: string;
  /** Row height (default: 32 / 44). Set here rather than as a CSS variable, because virtual scrolling needs to know it in JS */
  rowHeightCompact?: number;
  rowHeightComfortable?: number;
}

/** Passed to a `toolbar` function (to control the grid from your own toolbar) */
export interface GridToolbarContext<TData> {
  table: Table<TData>;
  density: GridDensity;
  setDensity: (density: GridDensity) => void;
  /**
   * Filtered rows, all rows and selected rows.
   * With manualFiltering or dataSource the total is unknown, so both are the number of matching rows (rowCount / totalCount).
   * While "all matching rows" is selected with dataSource, selectedRows is the number of matching rows minus the excluded rows
   */
  shownRows: number;
  totalRows: number;
  /** Loading (`loading`, or dataSource blocks are being loaded) */
  loading: boolean;
  selectedRows: number;
  /** Number of filtered columns, and clearing all filters */
  filterCount: number;
  clearFilters: () => void;
  /** undefined without onSaveDefaults */
  saveDefaults?: () => void;
  /** undefined when enableColumnsToolPanel is false */
  toggleColumnsPanel?: () => void;
  isColumnsPanelOpen: boolean;
  autoSizeAllColumns: () => void;
}

/**
 * Column state that can be persisted (My Defaults). Can be saved as JSON.
 * Ids of columns no longer in the column definitions are dropped when restoring
 */
export interface ColumnState {
  /** For migrating when the shape changes */
  version: 1;
  visibility: Record<string, boolean>;
  /** Column order (empty means the order of the column definitions) */
  order: string[];
  pinning: { left?: string[]; right?: string[] };
  /** Column widths changed by hand (columns not listed use their `size`) */
  sizing: Record<string, number>;
  density: GridDensity;
  filters: ColumnFiltersState;
  sorting: SortingState;
}

/** Methods exposed through apiRef */
export interface GridApi {
  /**
   * Reloads with the same query (e.g. after saving). With dataSource, keeps the scroll position and reloads the visible blocks
   * (the old rows stay until the new ones arrive; blocks out of view are dropped and load from skeleton rows when scrolled back to).
   * Resolves when the visible blocks arrive.
   * With manualFiltering / manualSorting, calls onQueryChange again with the current query (resolves immediately)
   */
  refresh(): Promise<void>;
  /**
   * Scrolls the row into view (default: centered).
   * Rows that are filtered out or not loaded with dataSource are not scrolled to, and false is returned (use locateRow for rows not loaded)
   */
  scrollToRow(rowId: string, options?: { align?: 'start' | 'center' | 'end' | 'auto' }): boolean;
  /**
   * Focuses the cell (the starting point for keyboard navigation; scrolls if it is out of view).
   * Without columnId, uses the current column (or the first column). false if the row or column is missing (filtered out, not loaded, hidden)
   */
  focusCell(rowId: string, columnId?: string): boolean;
  /**
   * Like scrollToRow, but also reaches rows not loaded with dataSource (e.g. the row of a feature clicked on the map).
   * For rows not loaded, asks dataSource.getRowIndex for the position under the current query and scrolls there (the row loads afterwards).
   * `focus` also focuses a cell (true: the current column, or the first column; a column id: that column).
   * true if it scrolled. false if the row does not match the query, there is no getRowIndex, the query changed while waiting,
   * or another locateRow was called. Rejects if getRowIndex fails.
   * With `data`, and for loaded rows, same as scrollToRow / focusCell (resolves immediately)
   */
  locateRow(rowId: string, options?: { align?: 'start' | 'center' | 'end' | 'auto'; focus?: boolean | string }): Promise<boolean>;
  /**
   * Scrolls to a row position (0-based) in the current order (default: centered; to go back to the top, `scrollToIndex(0, { align: 'start' })`).
   * For when you know the position rather than the row id (e.g. a rank counted on the server). With dataSource the row need
   * not be loaded (it loads afterwards). false if there is no such row (the position is out of range)
   */
  scrollToIndex(index: number, options?: { align?: 'start' | 'center' | 'end' | 'auto' }): boolean;
  /**
   * Sets the filters and sorting from outside (an omitted side stays as is). Reflected in the floating filter inputs, and
   * onQueryChange / dataSource reloads happen as with changes made by hand. The shape of a filter value depends on the column type
   */
  setQuery(query: Partial<GridQuery>): void;
  /**
   * Clears the undo (Mod+Z) / redo history. The history is also cleared when `edits` is emptied from outside (after saving)
   * and when dataSource is recreated. Call this to clear it at other times (e.g. when replacing `data` with different data)
   */
  clearUndoHistory(): void;
}

/** Query for filtering and sorting on the server (passed to onQueryChange and GridDataSource.getRows) */
export interface GridQuery {
  filters: ColumnFiltersState;
  sorting: SortingState;
}

export interface GetRowsParams extends GridQuery {
  /** Range of rows to fetch (positions in the order of matching rows; endRow is exclusive) */
  startRow: number;
  endRow: number;
  /** Aborted when the query changes or scrolling makes the request unnecessary */
  signal: AbortSignal;
}

export interface GetRowsResult<TData> {
  rows: TData[];
  /** Number of matching rows (used for the virtual scroll's row count and the row count display) */
  totalCount: number;
}

/**
 * Loads rows block by block (dataSource). Only blocks in view are fetched with getRows; skeleton rows are rendered until they arrive.
 * When the query (filters, sorting) changes, loaded blocks are dropped and loading starts again from the top.
 * To reload at the current position (e.g. after saving), call refresh() on apiRef (recreating the dataSource reloads the same way)
 */
export interface GridDataSource<TData> {
  getRows(params: GetRowsParams): Promise<GetRowsResult<TData>>;
  /** Rows per block (default: 100) */
  blockSize?: number;
  /** Maximum number of blocks kept (default: 50). Beyond that, the least recently viewed are dropped */
  maxBlocks?: number;
  /**
   * Position of the row under the current query (filters, sorting) (0-based; -1 if it does not match).
   * If provided, apiRef's locateRow can scroll to rows not loaded yet (in SQL, look up the row's id in a row_number() with the query's conditions and order)
   */
  getRowIndex?(rowId: string, query: GridQuery & { signal: AbortSignal }): Promise<number>;
}

/** A cell skipped when pasting (onPasteError) */
export interface GridPasteSkippedCell {
  rowId: string;
  columnId: string;
  /** The text that was to be pasted */
  text: string;
  /**
   * 'invalid': cannot be read as a value of the column (text in a number column, a value not in the choices, empty in a
   * non-nullable column etc.; the reason is in `error`).
   * 'readonly': the cell is not editable. 'unsupported': the column cannot turn text into a value (geometry, or a plugin
   * editor column without fromCopyText)
   */
  reason: 'invalid' | 'readonly' | 'unsupported';
  /** Reason for reason: 'invalid' (a key of editor.errors in the locale, as in the editor; 'invalid' when a plugin's fromCopyText could not read it) */
  error?: DraftError | 'invalid';
}

/** A cell (onCellHover, the ends of a GridCellRange) */
export interface GridCellPosition {
  rowId: string;
  columnId: string;
}

/** The range of cells selected with selectionMode: 'cell' (two or more cells) */
export interface GridCellRange {
  /** The cell where the range started (the cell pressed when dragging, or the focused cell before Shift was pressed) */
  anchor: GridCellPosition;
  /** The other end of the range (the focused cell) */
  focus: GridCellPosition;
  /** Columns in the range (left to right; excludes the selection and actions columns) */
  columnIds: string[];
  /** Rows in the range (top to bottom; excludes rows not loaded with dataSource) */
  rowIds: string[];
}

/**
 * Selection of "all matching rows" with dataSource (the header checkbox). Since it includes rows not loaded, it is
 * expressed as "rows matching the current query, except excludedIds" rather than row ids (for bulk operations, pass the
 * query and excludedIds to the server)
 */
export interface GridSelectAllState {
  /** Row ids excluded from all rows */
  excludedIds: string[];
}

/** Pass all rows (or the rows filtered on the server) in `data` */
interface LocalDataProps<TData> {
  data: TData[];
  dataSource?: undefined;
  /** Returns the row key (like TanStack's getRowId) */
  getRowId?: (row: TData, index: number) => string;
}

/** Load block by block with dataSource. getRowId is required, since row positions change with sorting */
interface RemoteDataProps<TData> {
  data?: undefined;
  dataSource: GridDataSource<TData>;
  getRowId: (row: TData, index: number) => string;
}

/**
 * Props of the main kazamap-grid component. Pass either `data` (local rows) or `dataSource` (block loading)
 */
export type KazamapGridProps<TData> = KazamapGridBaseProps<TData> & (LocalDataProps<TData> | RemoteDataProps<TData>);

export interface KazamapGridBaseProps<TData> {
  columns: KazamapColumnDef<TData, any>[];

  /**
   * Does not filter in the grid; only reports the query via onQueryChange (default: false; always true with dataSource).
   * Pass the matching rows (or one page) in `data`. Distinct value lists are built from the local data, so pass loadDistinctValues
   */
  manualFiltering?: boolean;

  /** Does not sort in the grid; only reports the query via onQueryChange (default: false; always true with dataSource) */
  manualSorting?: boolean;

  /**
   * Called when the filters or sorting change (also once after the first render, to fetch with initialColumnState's query).
   * Filters are the values after the floating filter's input delay (debounceMs), so you can call your API directly
   */
  onQueryChange?: (query: GridQuery) => void;

  /** Number of matching rows (when passing one page with manualFiltering; used for the row count display; default: data.length) */
  rowCount?: number;

  /** Loading (shows a translucent overlay over the rows and a progress bar at the top). With dataSource the grid shows it itself */
  loading?: boolean;

  /**
   * Called when dataSource.getRows fails (aborts are not reported). The grid shows a load error (messages.dataSource.loadFailed)
   * and a retry button in that block's rows. A failed reload (refresh) keeps the old rows, so this is the only place it is reported
   */
  onError?: (error: unknown, params: GetRowsParams) => void;

  /**
   * Loads distinct value lists (used for every distinct column without its own floatingFilter.loadDistinctValues).
   * Pass it with manualFiltering or dataSource, since the local rows hold only some of the values
   */
  loadDistinctValues?: LoadDistinctValues;

  /** Whether to pass the other columns' filters to loadDistinctValues (default: 'others'). A column's floatingFilter.distinctFilters takes precedence */
  distinctFilters?: DistinctFilterScope;

  /** Controls the grid from outside (refresh etc.) */
  apiRef?: Ref<GridApi | null>;

  /** Display density (default: 'compact') */
  density?: GridDensity;

  /** Whether to show the floating filter row under the header (default: true) */
  enableFloatingFilter?: boolean;

  /** Whether to enable the Columns Tool Panel in the right sidebar (default: true) */
  enableColumnsToolPanel?: boolean;

  /**
   * Whether columns can be reordered by dragging their headers (default: true).
   * Columns move only among pinned columns or among unpinned columns, and columns in a column group only within that
   * group (dragging a group header moves the whole group)
   */
  enableColumnReorder?: boolean;

  /**
   * The toolbar at the top (default: the built-in toolbar). false hides it.
   * A function is rendered instead of the built-in toolbar (switching density, saving, opening the Columns Panel etc. are called from its argument)
   */
  toolbar?: false | ((ctx: GridToolbarContext<TData>) => ReactNode);

  /**
   * The footer at the bottom (default: none). true shows the built-in footer with row counts (filtered / all, selected).
   * A function is rendered instead of the built-in one (same argument as toolbar; counts, clearing filters etc. come from it)
   */
  footer?: boolean | ((ctx: GridToolbarContext<TData>) => ReactNode);

  /** Whether to use virtual scrolling (default: true; always true with dataSource) */
  virtualized?: boolean;

  /**
   * Display mode (default: 'sheet'). With 'entity', rows grow to fit their content (rowHeight is the minimum height),
   * vertical grid lines are removed, and rowActions are shown only on the hovered row
   */
  mode?: GridMode;

  /**
   * Fixed row height (if unset, theme.rowHeightCompact / rowHeightComfortable by density, or else 32 / 44).
   * With mode: 'entity' this is the minimum height (if unset, 48 / 60)
   */
  rowHeight?: number;

  /** Row actions (edit, delete etc.). Shown in a column pinned to the right and in the row's context menu (menuOnly ones only in the menu). Can be recreated on every render */
  rowActions?: GridRowAction<TData>[];

  /** Width of the row actions column (default: based on the number of buttons and their text) */
  rowActionsWidth?: number;

  /** Items added to column headers' context menus, listed above the grid's items (pin, width). System columns and group headers get no menu. Can be recreated on every render */
  headerMenuActions?: GridHeaderMenuAction[];

  /**
   * Called when a column header is clicked (except on the sort indicator, sub-label and resize handle; not for system columns or group headers).
   * When set, clicking the header does not sort; sorting happens only around the indicator at the right end. When unset, clicking anywhere on the header sorts.
   * Not called when text was just selected (a selection remains). Returning true (or a Promise of it) briefly changes the name's color (e.g. to show it was copied)
   */
  onHeaderClick?: (columnId: string, event: ReactMouseEvent<HTMLElement>) => boolean | void | Promise<boolean | void>;

  /**
   * Keyboard navigation (default: true). Clicking a cell or tabbing into the grid focuses a cell; arrow keys etc. move,
   * Enter edits, Space selects the row, and the menu key opens the row actions menu (bindings in keyBindings)
   */
  keyboardNavigation?: boolean;

  /** Key bindings (merged over DEFAULT_KEY_BINDINGS; false disables an action). e.g. `{ edit: ['Enter', 'F2', 'e'], nextCell: false }` */
  keyBindings?: GridKeyBindings;

  /**
   * Called when a key is pressed while a cell has focus (before the grid handles it). Call e.preventDefault() to stop the grid from acting.
   * `cell` is the focused cell (null if none)
   */
  onCellKeyDown?: (e: ReactKeyboardEvent<HTMLElement>, cell: { rowId: string; columnId: string; row: TData } | null) => void;

  /** Called when a row is clicked */
  onRowClick?: (row: TData) => void;

  /**
   * Row selection (default: false). 'multiple' adds a checkbox column at the start (Shift+click, or holding a checkbox
   * and dragging over other rows, selects a range; the header checkbox selects all filtered rows).
   * 'single' selects by clicking a row (Cmd / Ctrl+click deselects).
   * With dataSource, the header checkbox selects "all matching rows" (including rows not loaded; selectAll / onSelectAllChange).
   * Shift and drag ranges cover only loaded rows
   */
  rowSelection?: 'single' | 'multiple' | false;

  /**
   * With rowSelection: 'multiple', clicking a row also selects / deselects it like the checkbox (default: false; only the checkbox and Space).
   * Shift+click selects a range. The double-click that starts editing a cell also toggles it on the first click
   */
  selectOnRowClick?: boolean;

  /**
   * Unit of mouse selection (default: 'row'). With 'row', clicking a cell selects rows according to rowSelection / selectOnRowClick.
   * With 'cell', dragging over cells, Shift+click, Shift+arrow keys etc. select a range of cells; Mod+C copies the range as TSV and Mod+V pastes TSV (onPasteError).
   * With 'cell', clicking a cell does not select the row (select rows with the checkbox and Space). Double-click still edits.
   * Same as 'row' when keyboardNavigation is false
   */
  selectionMode?: 'row' | 'cell';

  /** Called when the selected cell range changes with selectionMode: 'cell' (a range of two or more cells; null when back to a single cell) */
  onCellRangeChange?: (range: GridCellRange | null) => void;

  /** Selected row ids (controlled; e.g. to change the selection from a map). If omitted, the grid keeps its own */
  selectedRowIds?: string[];

  /**
   * Called when the selection changes. `rows` holds only rows present in `data` (rows removed from `data` or not loaded appear only in `ids`).
   * `ids` are getRowId values (the `data` index as a string without getRowId)
   */
  onSelectionChange?: (rows: TData[], ids: string[]) => void;

  /**
   * Whether "all matching rows" is selected with dataSource (controlled; null means not selected). If omitted, the grid keeps its own.
   * While selected, row checkboxes add to / remove from excludedIds, and selectedRowIds is ignored
   */
  selectAll?: GridSelectAllState | null;

  /**
   * Called when the "all matching rows" selection changes (the header checkbox, or a row checkbox while all are selected). `query` is the query at that time.
   * Entering select-all clears the selection by row id (onSelectionChange([], [])).
   * When the filters change (which changes what "all rows" means), or when selectedRowIds changes from outside to a
   * non-empty value while all are selected (e.g. a selection on the map), select-all is cleared and this is called with null
   */
  onSelectAllChange?: (state: GridSelectAllState | null, query: GridQuery) => void;

  /**
   * Class name added to the row (tr), to tell rows apart in your CSS (pending deletes, conflicting rows etc.). `row` is the original row passed in `data`.
   * Overriding --kz-grid-row-tint colors the row, including cells in pinned columns. Not called for skeleton rows or failed rows
   */
  getRowClassName?: (row: TData, rowId: string) => string | undefined;

  /** Called when the hovered row changes (for highlighting on a map). null when the pointer leaves the rows */
  onRowHover?: (row: TData | null, rowId: string | null) => void;

  /** Row id to highlight as hovered (controlled; e.g. the row of a feature hovered on the map). The row under the pointer is highlighted separately */
  hoveredRowId?: string | null;

  /**
   * Cell hover (called regardless of selectionMode). Moving from cell to cell does not go through null; leaving the row
   * cells (to a header, outside the grid, the selection column or the actions column) gives null.
   * `row` is the original row passed in `data`
   */
  onCellHover?: (cell: (GridCellPosition & { row: TData }) | null) => void;

  /**
   * Called when "zoom the map to this shape" is triggered in a geometry column: double-clicking a non-editable cell, or
   * the button next to the cell. The button is shown only when this is set. Moving the map is up to you
   * (useSpatialGridSync in @kazamap/grid/geometry handles it)
   */
  onGeometryFocus?: (e: GeometryFocusEvent<TData>) => void;

  /** Called when a cell edit is committed (only when the value changed) */
  onCellValueChange?: (params: CellValueChangeParams<TData>) => void;

  /**
   * Called when some cells could not be pasted with Mod+V in selectionMode: 'cell' (once per paste).
   * Pasted cells are reported one by one via onCellValueChange. Anything beyond the table's right or bottom edge is dropped
   */
  onPasteError?: (skipped: GridPasteSkippedCell[]) => void;

  /** Pending edits (controlled). If omitted, the grid keeps its own */
  edits?: EditBuffer;

  /** Called when the pending edits change */
  onEditsChange?: (edits: EditBuffer) => void;

  /** Rendering and editing per dataType (e.g. geometryPlugin() from @kazamap/grid/geometry). The array can be inline (its elements are compared with ===), but don't recreate the plugins themselves on every render */
  plugins?: KazamapGridPlugin[];

  /** Called when the "Save as default" button (messages.toolbar.saveDefaults) is pressed */
  onSaveDefaults?: (state: ColumnState) => void;

  /**
   * Initial column state (restoring My Defaults). Read only on the first render.
   * If you load it asynchronously, render the grid after it has loaded, or recreate the grid by changing its key
   */
  initialColumnState?: Partial<ColumnState>;

  /**
   * Messages, language and time zone (default: from the nearest <GridLocaleProvider>, or else GRID_LOCALE_EN).
   * GRID_LOCALE_EN / GRID_LOCALE_JA, or one made with createGridLocale({ lang, timeZone, messages })
   */
  locale?: GridLocale;

  /** Custom theme */
  theme?: GridTheme;

  /** Class name / style */
  className?: string;
  style?: CSSProperties;

  /** Accessible name of the grid. Set on the role="grid" element with keyboard navigation, otherwise on the table */
  'aria-label'?: string;
  'aria-labelledby'?: string;
}
