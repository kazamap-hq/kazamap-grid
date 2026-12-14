import { useState, useRef, useMemo, useCallback, useEffect, useLayoutEffect, useId, useImperativeHandle, useReducer } from 'react';
import {
  useReactTable,
  getCoreRowModel,
  getFacetedRowModel,
  getFacetedUniqueValues,
  getFilteredRowModel,
  getSortedRowModel,
  flexRender,
  type Column,
  type Row,
  type SortingState,
  type ColumnFiltersState,
  type VisibilityState,
  type ColumnPinningState,
  type RowSelectionState,
} from '@tanstack/react-table';
import { flushSync } from 'react-dom';
import { elementScroll, observeElementOffset, useVirtualizer } from '@tanstack/react-virtual';
import type {
  CellValueChangeParams,
  GridCellRange,
  GridPasteSkippedCell,
  KazamapGridProps,
  GridDensity,
  GridRowAction,
  KazamapColumnDef,
  EditBuffer,
  CellEditorProps,
  GridToolbarContext,
  GridQuery,
  GridSelectAllState,
} from '../types';
import { GridRow, type GridRowApi, type GridRowConfig } from '../components/GridRow';
import { FloatingFilterRow } from '../components/FloatingFilterRow';
import { ColumnsToolPanel } from '../components/ColumnsToolPanel';
import { ColumnHeaderMenu } from '../components/ColumnHeaderMenu';
import { COPIED_MS, HeaderSubLabel } from '../components/HeaderSubLabel';
import { EMPTY_EDITS, applyEdits, getPath, isEqualValue, setCell } from './edit_buffer';
import { accessorPaths, copyTextOf, prepareColumns, resolveHandlers } from './plugins';
import { emptyValueOf } from './cell_value';
import { pasteValueOf } from './paste';
import { nextBoolean, readBoolean, writeBoolean } from './boolean';
import { pinningOfColumns, sanitizeColumnState } from './column_state';
import { pinnedCellProps } from './pinning';
import { moveColumns, type DropPosition } from './column_order';
import { GridLocaleContext, formatMessage, isSameGridLocale, useGridLocale } from './locales';
import { isSameItems, useRecreationWarning, useStable } from './stable_props';
import { autoSizeWidthOf, cellMetricsOf } from './auto_size';
import { DEFAULT_BLOCK_SIZE, useDataSourceRows } from './data_source';
import { DistinctSourceContext, type DistinctSource } from './distinct_source';
import { selectColumn, selectedIdsOf, toSelectionState, type SelectionActions } from './selection';
import { ACTIONS_COLUMN_ID, SELECT_COLUMN_ID, isSystemColumn, withSystemColumns, withoutSystemColumns } from './system_columns';
import { createKeyTracker, keyBindingEntries, matchesKey, type GridKeyAction } from './keyboard';
import { RowActionsMenu, actionsColumn, defaultActionsWidth, type RowActionsContext } from './row_actions';
import { isComposingKey } from './ime';
import { fromTsv, rangeBoundsOf, toTsv } from './cell_range';
import { startDragAutoScroll, type AutoScrollBounds } from './drag_auto_scroll';
import { GridPortalStyleContext } from './portal_style';

/**
 * Maximum height of the scrolling content. Browsers cap element height (about 17 million px in WebKit and Firefox), so
 * when the total row height exceeds this (about 300,000 rows at 32px), the scroll position is scaled down to fit (1px of scrolling moves several px)
 */
const MAX_SCROLL_HEIGHT = 10_000_000;

/** Minimum row height in mode: 'entity' (compact / comfortable) */
const ENTITY_ROW_HEIGHTS = { compact: 48, comfortable: 60 } as const;

/** One undo history entry (one write by commitEdits) */
type UndoEntry = { rowId: string; colId: string; before: unknown; after: unknown }[];
/** Maximum number of undo steps */
const UNDO_LIMIT = 100;
const isEmptyEdits = (edits: EditBuffer) => Object.keys(edits).length === 0;

/** Range-extending action → the move action in the same direction */
const EXTEND_ACTIONS: Partial<Record<GridKeyAction, GridKeyAction>> = {
  extendUp: 'moveUp',
  extendDown: 'moveDown',
  extendLeft: 'moveLeft',
  extendRight: 'moveRight',
  extendRowStart: 'moveRowStart',
  extendRowEnd: 'moveRowEnd',
  extendTop: 'moveTop',
  extendBottom: 'moveBottom',
  extendPageUp: 'pageUp',
  extendPageDown: 'pageDown',
};

const titleOf = (colDef: KazamapColumnDef<any>, columnId: string) => (typeof colDef.header === 'string' ? colDef.header : columnId);

export function KazamapGrid<TData>(props: KazamapGridProps<TData>) {
  const {
    data: dataProp,
    dataSource,
    columns,
    manualFiltering: manualFilteringProp = false,
    manualSorting: manualSortingProp = false,
    onQueryChange,
    rowCount,
    loading: loadingProp = false,
    onError,
    loadDistinctValues,
    distinctFilters = 'others',
    apiRef,
    density: propDensity = 'compact',
    enableFloatingFilter = true,
    enableColumnsToolPanel = true,
    enableColumnReorder = true,
    toolbar,
    footer,
    virtualized: virtualizedProp = true,
    mode = 'sheet',
    rowHeight: customRowHeight,
    rowActions,
    rowActionsWidth,
    headerMenuActions,
    onHeaderClick,
    getRowId,
    keyboardNavigation = true,
    keyBindings,
    onCellKeyDown,
    onRowClick,
    rowSelection: rowSelectionMode = false,
    selectionMode: selectionModeProp = 'row',
    onCellRangeChange,
    onCellHover,
    selectOnRowClick = false,
    selectedRowIds: selectedRowIdsProp,
    onSelectionChange,
    selectAll: selectAllProp,
    onSelectAllChange,
    onRowHover,
    hoveredRowId,
    getRowClassName,
    onGeometryFocus,
    onCellValueChange,
    onPasteError,
    edits: editsProp,
    onEditsChange,
    plugins,
    onSaveDefaults,
    initialColumnState,
    locale: localeProp,
    theme,
    className = '',
    style,
    'aria-label': ariaLabel,
    'aria-labelledby': ariaLabelledBy,
  } = props;
  // Child components read the locale with useGridLocale(), so wrap them in the Provider
  const contextLocale = useGridLocale();
  // Treat a locale recreated inline with the same contents as the same locale (so the handlers below aren't recreated)
  const locale = useStable(localeProp ?? contextLocale, isSameGridLocale);
  const { lang, messages: m } = locale;
  useRecreationWarning(
    props,
    { columns, dataSource, 'plugins[0]': plugins?.[0] },
    'Define it outside the component or wrap it in useMemo; otherwise the grid rebuilds its columns (columns, plugins) or reloads its rows (dataSource) on every render.',
  );

  // With dataSource, the server filters and sorts, and only the rows visible in the virtual scroll are loaded
  const isRemote = dataSource !== undefined;
  const manualFiltering = isRemote || manualFilteringProp;
  const manualSorting = isRemote || manualSortingProp;
  const virtualized = isRemote || virtualizedProp;

  // State (initialColumnState is read only on the first render; ids of columns not in the column definitions are dropped)
  const [saved] = useState(() => sanitizeColumnState(columns, initialColumnState));
  const [density, setDensity] = useState<GridDensity>(saved.density ?? propDensity);
  const [sorting, setSorting] = useState<SortingState>(saved.sorting ?? []);
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>(saved.filters ?? []);
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>(saved.visibility ?? {});
  const [columnOrder, setColumnOrder] = useState<string[]>(saved.order ?? []);
  const [columnPinning, setColumnPinning] = useState<ColumnPinningState>(() => saved.pinning ?? pinningOfColumns(columns));
  const [columnSizing, setColumnSizing] = useState<Record<string, number>>(saved.sizing ?? {});
  const [isPanelOpen, setIsPanelOpen] = useState(false);
  // Row selection (controlled when selectedRowIds is given; same pattern as edits)
  const [innerSelection, setInnerSelection] = useState<RowSelectionState>({});
  const controlledSelection = useMemo(() => selectedRowIdsProp && toSelectionState(selectedRowIdsProp), [selectedRowIdsProp]);
  const idSelection = controlledSelection ?? innerSelection;
  // Selection of "all rows matching the query" with dataSource (controlled when selectAll is given)
  const [innerSelectAll, setInnerSelectAll] = useState<GridSelectAllState | null>(null);
  const selectAllState = isRemote && rowSelectionMode === 'multiple' ? (selectAllProp !== undefined ? selectAllProp : innerSelectAll) : null;
  // Anchor of a Shift+click range
  const anchorRowIdRef = useRef<string | null>(null);
  const selectionActionsRef = useRef<SelectionActions | null>(null);
  // Range selection by dragging over the checkbox column (row pressed, selection before pressing). endDragRef removes the window listeners
  const dragRef = useRef<{
    startId: string;
    lastId: string;
    value: boolean;
    baseSelection: RowSelectionState;
    baseSelectAll: GridSelectAllState | null;
    moved: boolean;
  } | null>(null);
  const endDragRef = useRef<(() => void) | null>(null);
  useEffect(() => () => endDragRef.current?.(), []);

  // Inline Cell Editing State
  const [editing, setEditing] = useState<{ rowId: string; colId: string } | null>(null);
  // Last props passed to the editorPlacement: 'grid' editor (per rowId:colId; used when the row disappears during editing)
  const gridEditorRef = useRef<{ key: string; props: CellEditorProps<TData> } | null>(null);
  const [innerEdits, setInnerEdits] = useState<EditBuffer>(EMPTY_EDITS);
  const edits = editsProp ?? innerEdits;
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [headerMenu, setHeaderMenu] = useState<{ columnId: string; x: number; y: number } | null>(null);
  const [rowMenu, setRowMenu] = useState<{ rowId: string; x: number; y: number } | null>(null);
  // Header for which onHeaderClick returned true (its name changes color briefly)
  const [doneHeader, setDoneHeader] = useState<string | null>(null);
  useEffect(() => {
    if (!doneHeader) return;
    const timer = setTimeout(() => setDoneHeader(null), COPIED_MS);
    return () => clearTimeout(timer);
  }, [doneHeader]);
  // Reordering by dragging headers: the column being moved (the group, for a column group header) and the column showing the insertion line
  const [headerDrag, setHeaderDrag] = useState<string | null>(null);
  const [headerDrop, setHeaderDrop] = useState<{ id: string; position: DropPosition } | null>(null);
  // Keyboard navigation: the focused cell. Focus is held by the scroll viewport (so it isn't lost when virtual scrolling removes the cell)
  const [activeCell, setActiveCell] = useState<{ rowId: string; colId: string } | null>(null);
  // selectionMode: 'cell': anchor of the cell range (the other end is the focused cell; null means no range, only the focused cell).
  // Without keyboard navigation there is no focused cell, so no range is selected either
  const cellMode = selectionModeProp === 'cell' && keyboardNavigation;
  const [rangeAnchor, setRangeAnchor] = useState<{ rowId: string; colId: string } | null>(null);
  useEffect(() => {
    if (!cellMode) setRangeAnchor(null);
  }, [cellMode]);
  // Range selection by dragging over cells (cell pressed, last cell entered, whether it moved to another cell). endCellDragRef removes the window listeners
  const cellDragRef = useRef<{ start: { rowId: string; colId: string }; lastKey: string; moved: boolean } | null>(null);
  const endCellDragRef = useRef<(() => void) | null>(null);
  useEffect(() => () => endCellDragRef.current?.(), []);
  // Prefix of the focused cell's id (referenced by aria-activedescendant)
  const gridId = useId();
  const keyBindingsKey = JSON.stringify(keyBindings);
  const keyEntries = useMemo(() => keyBindingEntries(keyBindings), [keyBindingsKey]); // eslint-disable-line react-hooks/exhaustive-deps -- not recreated when passed inline
  // Remember pressed keys for key sequences ("g g")
  const [resolveKey] = useState(() => createKeyTracker());
  // When moving to a dataSource row not loaded yet, focus that row once it arrives
  const pendingActiveRef = useRef<{ index: number; colId: string } | null>(null);
  // Position of the focused row (when the row is removed by deletion or filtering, focus moves to the row now at the same position)
  const lastActiveIndexRef = useRef<number | null>(null);
  const pointerDownRef = useRef(false);
  // While focusCell is moving focus (focusCell decides the target cell)
  const skipFocusEntryRef = useRef(false);
  const menuKeyAtRef = useRef(0);

  // Don't sort on the click between pressing and releasing a resize handle (releasing over a header would count as a header click)
  const resizingRef = useRef(false);

  // When a column shrinks, keep the width up to the visible right edge so the browser doesn't clamp the scroll position and jump to columns on the left.
  // The extra space shrinks as the user scrolls left and is removed once the width is back to the total column width
  const [keptWidth, setKeptWidth] = useState(0);
  const keepRightEdge = () => {
    const el = parentRef.current;
    if (el) setKeptWidth(el.scrollLeft + el.clientWidth);
  };
  const shrinkKeptWidth = () => {
    const el = parentRef.current;
    if (!el || keptWidth === 0) return;
    const right = el.scrollLeft + el.clientWidth;
    if (right >= keptWidth) return;
    setKeptWidth(right <= table.getTotalSize() ? 0 : right);
  };

  // The shadow at the edge of pinned columns shows only when columns are hidden beneath them (toggled by attribute instead of re-rendering on every scroll)
  const updateScrollEdges = () => {
    const el = parentRef.current;
    if (!el) return;
    el.toggleAttribute('data-overflow-left', el.scrollLeft > 0);
    el.toggleAttribute('data-overflow-right', el.scrollLeft + el.clientWidth < el.scrollWidth - 1);
  };
  // Height where rows are visible (viewport height − header height). Measured after render and stored, so layout isn't read during render.
  // Only used while the scroll is scaled, so only measured then (grids without scaling aren't re-rendered)
  const [rowsViewportHeight, setRowsViewportHeight] = useState(0);
  const scrollCompressedRef = useRef(false);
  const measureLayout = () => {
    updateScrollEdges();
    const el = parentRef.current;
    if (el && scrollCompressedRef.current) setRowsViewportHeight(el.clientHeight - (theadRef.current?.offsetHeight ?? 0));
  };
  // Changes with column widths, pinning, visibility, panels opening and closing, and the number of header rows, so update on every render. When only the viewport size changes, ResizeObserver handles it
  useEffect(measureLayout);
  useEffect(() => {
    const el = parentRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measureLayout);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const startResize = (handler: (e: unknown) => void) => (e: React.MouseEvent | React.TouchEvent) => {
    keepRightEdge();
    resizingRef.current = true;
    // click arrives right after mouseup, so reset after it
    const end = () =>
      setTimeout(() => {
        resizingRef.current = false;
      });
    window.addEventListener(e.type === 'touchstart' ? 'touchend' : 'mouseup', end, { once: true });
    handler(e);
  };

  const isEntity = mode === 'entity';
  // Minimum height in entity mode (rows grow to fit their content and the virtualizer measures rendered rows)
  const rowHeight = customRowHeight ?? (isEntity ? ENTITY_ROW_HEIGHTS[density] : density === 'compact' ? (theme?.rowHeightCompact ?? 32) : (theme?.rowHeightComfortable ?? 44));

  // plugins is often passed as an inline array, so compare by element
  const stablePlugins = useStable(plugins, isSameItems);
  const handlers = useMemo(() => resolveHandlers(stablePlugins, locale), [stablePlugins, locale]);
  const distinctSource = useMemo<DistinctSource>(() => ({ load: loadDistinctValues, filters: distinctFilters }), [loadDistinctValues, distinctFilters]);
  // TanStack recomputes the filtered rows only when columnFilters changes.
  // Also refilter when filterFn changes (when the locale's time zone or the plugins change)
  const firstHandlers = useRef(handlers);
  useEffect(() => {
    if (handlers === firstHandlers.current) return;
    setColumnFilters(f => (f.length ? [...f] : f));
  }, [handlers]);
  // Row actions column. Actions go into a ref on every render; the column is recreated only when its width changes
  const rowActionsRef = useRef<RowActionsContext<TData> | null>(null);
  // menuOnly actions appear only in the row context menu (if there are no buttons for the column, the column isn't added)
  const hasActions = Boolean(rowActions?.some(a => !a.menuOnly));
  const actionsWidth = hasActions ? (rowActionsWidth ?? defaultActionsWidth(rowActions as GridRowAction<unknown>[])) : 0;
  const tableColumns = useMemo(() => {
    const prepared = prepareColumns(columns, handlers);
    return [
      ...(rowSelectionMode === 'multiple' ? [selectColumn<TData>(selectionActionsRef)] : []),
      ...prepared,
      ...(actionsWidth ? [actionsColumn<TData>(rowActionsRef, actionsWidth)] : []),
    ];
  }, [columns, handlers, rowSelectionMode, actionsWidth]);
  const systemColumns = { select: rowSelectionMode === 'multiple', actions: hasActions };
  // TanStack memoizes column order by the reference of the pinning arrays, so don't recreate them on every render (otherwise every row's cell order is recomputed on each render)
  const tablePinning = useMemo(
    () => withSystemColumns(columnPinning, { select: systemColumns.select, actions: systemColumns.actions }),
    [columnPinning, systemColumns.select, systemColumns.actions],
  );
  const paths = useMemo(() => accessorPaths(columns), [columns]);

  const query = useMemo<GridQuery>(() => ({ filters: columnFilters, sorting }), [columnFilters, sorting]);
  // If setColumnFilters ran only because the column definitions changed (filterFn recreated), the filters are the same, so don't notify
  const queryKey = JSON.stringify(query);
  const remote = useDataSourceRows(dataSource, query, onError);
  // The original rows passed in `data` (with dataSource, the loaded blocks concatenated)
  const data: TData[] = isRemote ? remote.rows : (dataProp ?? []);

  // getRowId is often an inline function. As a dependency it would recreate data on every render and recompute the row model
  const getRowIdRef = useRef(getRowId);
  getRowIdRef.current = getRowId;
  const rowIdOf = useCallback((row: TData, index: number) => getRowIdRef.current?.(row, index) ?? String(index), []);

  // data with pending edits applied (filtering, sorting and display use this)
  const viewData = useMemo(() => applyEdits(data, edits, rowIdOf, id => paths.get(id)), [data, edits, rowIdOf, paths]);

  // While all rows are selected, render loaded rows that weren't deselected as selected
  const excludedKey = selectAllState?.excludedIds.join('\u0000');
  const rowSelection = useMemo(() => {
    if (!selectAllState) return idSelection;
    const excluded = new Set(selectAllState.excludedIds);
    const next: RowSelectionState = {};
    data.forEach((row, i) => {
      const id = rowIdOf(row, i);
      if (!excluded.has(id)) next[id] = true;
    });
    return next;
  }, [idSelection, excludedKey, data, rowIdOf]); // eslint-disable-line react-hooks/exhaustive-deps -- selectAllState is compared by excludedKey

  rowActionsRef.current = rowActions?.length ? { actions: rowActions, originalOf: row => data[row.index] } : null;

  const handlerOf = (colDef: KazamapColumnDef<TData>) => (colDef.dataType ? handlers.get(colDef.dataType) : undefined);

  const canEdit = useCallback(
    (colDef: KazamapColumnDef<TData>, colId: string, original: TData) =>
      paths.has(colId) && (typeof colDef.editable === 'function' ? colDef.editable(original) : Boolean(colDef.editable)),
    [paths],
  );

  // The last edits written (to tell whether edits were cleared from outside or became empty because undo restored the original values)
  const emittedEditsRef = useRef<EditBuffer | null>(null);
  const updateEdits = (next: EditBuffer) => {
    emittedEditsRef.current = next;
    if (editsProp === undefined) setInnerEdits(next);
    onEditsChange?.(next);
  };

  // Undo / redo history. One entry is one write by commitEdits (the value before and after for each cell).
  // The whole EditBuffer isn't kept (edits are cleared from outside after saving, so restoring it would roll back saved changes too)
  const historyRef = useRef<{ undo: UndoEntry[]; redo: UndoEntry[] }>({ undo: [], redo: [] });
  const clearUndoHistory = () => {
    historyRef.current = { undo: [], redo: [] };
  };
  // Cleared when edits are cleared from outside (after saving). Not cleared when undo restored the original values and emptied it, or when it is always passed empty
  const prevEditsRef = useRef(edits);
  useEffect(() => {
    const prev = prevEditsRef.current;
    prevEditsRef.current = edits;
    const emitted = emittedEditsRef.current;
    if (prev !== edits && isEmptyEdits(edits) && !isEmptyEdits(prev) && emitted && !isEmptyEdits(emitted)) clearUndoHistory();
  }, [edits]);
  // Cleared when the dataSource is recreated (row ids may refer to different rows)
  const prevDataSourceRef = useRef(dataSource);
  useEffect(() => {
    if (prevDataSourceRef.current !== dataSource) clearUndoHistory();
    prevDataSourceRef.current = dataSource;
  }, [dataSource]);

  // Commit several cells at once (the EditBuffer is updated once; onCellValueChange is called for each changed cell).
  // Calling commitEdit repeatedly builds each from the same render's edits, so only the last cell would remain.
  // Each write is pushed to history (source: 'undo' goes to the redo history, 'redo' to the undo history; a normal write clears the redo history)
  const commitEdits = (changes: { rowId: string; colId: string; value: unknown }[], source: 'edit' | 'undo' | 'redo' = 'edit') => {
    // Close only that cell's editor (toggling another cell's value doesn't discard the draft of an open editor)
    setEditing(e => (e && changes.some(c => c.rowId === e.rowId && c.colId === e.colId) ? null : e));
    let next = edits;
    const notices: CellValueChangeParams<TData>[] = [];
    for (const { rowId, colId, value } of changes) {
      const row = table.getCoreRowModel().rowsById[rowId];
      // For an editorPlacement: 'grid' editor, if the row disappeared during editing, commit with the row and value from when it opened
      const opened = !row && gridEditorRef.current?.key === `${rowId}:${colId}` ? gridEditorRef.current.props : undefined;
      if (!row && !opened) continue;
      const current = row ? row.getValue(colId) : opened?.value;
      const path = paths.get(colId);
      if (!path || isEqualValue(value, current)) continue;
      const original = row ? data[row.index] : (opened?.row as TData);
      next = setCell(next, rowId, colId, value, getPath(original, path));
      notices.push({ rowId, columnId: colId, oldValue: current, newValue: value, row: original });
    }
    if (!notices.length) return;
    const entry = notices.map(n => ({ rowId: n.rowId, colId: n.columnId, before: n.oldValue, after: n.newValue }));
    const history = historyRef.current;
    if (source === 'undo') history.redo.push(entry);
    else {
      history.undo.push(entry);
      if (history.undo.length > UNDO_LIMIT) history.undo.shift();
      if (source === 'edit') history.redo = [];
    }
    updateEdits(next);
    for (const n of notices) onCellValueChange?.(n);
  };

  const commitEdit = (rowId: string, colId: string, value: unknown) => commitEdits([{ rowId, colId, value }]);

  const cancelEdit = () => {
    setEditing(null);
  };

  // If an editor or menu disappears and focus has nowhere to go, return it to the grid (not when it moved to another input)
  const restoreFocus = () => {
    if (!keyboardNavigation) return;
    requestAnimationFrame(() => {
      const active = document.activeElement;
      if (!active || active === document.body) parentRef.current?.focus({ preventScroll: true });
    });
  };
  const wasEditing = useRef(false);
  useEffect(() => {
    if (wasEditing.current && !editing) restoreFocus();
    wasEditing.current = Boolean(editing);
  }, [editing]); // eslint-disable-line react-hooks/exhaustive-deps

  // Fit the content of the loaded rows (after filtering). Font and padding are taken from a rendered cell
  const autoSizeColumns = (columnIds: string[]) => {
    const grid = wrapperRef.current;
    if (!grid) return;
    const { rows } = table.getRowModel();
    const sizes: Record<string, number> = {};
    for (const id of columnIds) {
      const col = table.getColumn(id);
      if (!col) continue;
      const colDef = col.columnDef as KazamapColumnDef<TData>;
      const width = autoSizeWidthOf(col, rows, titleOf(colDef, id), handlerOf(colDef), cellMetricsOf(grid, id, [SELECT_COLUMN_ID, ACTIONS_COLUMN_ID]));
      if (width !== undefined) sizes[id] = width;
    }
    keepRightEdge();
    setColumnSizing(prev => ({ ...prev, ...sizes }));
  };
  const autoSizeColumn = (columnId: string) => autoSizeColumns([columnId]);
  const autoSizeAllColumns = () =>
    autoSizeColumns(
      table
        .getVisibleLeafColumns()
        .filter(c => !isSystemColumn(c.id) && c.getCanResize())
        .map(c => c.id),
    );

  // TanStack Table Instance
  const table = useReactTable({
    data: viewData,
    columns: tableColumns,
    state: {
      sorting,
      columnFilters,
      columnVisibility,
      columnOrder,
      columnPinning: tablePinning,
      columnSizing,
      rowSelection,
    },
    columnResizeMode: 'onChange',
    onSortingChange: setSorting,
    onColumnFiltersChange: setColumnFilters,
    onColumnVisibilityChange: setColumnVisibility,
    onColumnOrderChange: setColumnOrder,
    // Pinning of the selection and actions columns isn't kept in state (not included in My Defaults)
    onColumnPinningChange: updater => setColumnPinning(prev => withoutSystemColumns(typeof updater === 'function' ? updater(withSystemColumns(prev, systemColumns)) : updater)),
    onColumnSizingChange: setColumnSizing,
    onRowSelectionChange: updater => updateSelection(typeof updater === 'function' ? updater(rowSelection) : updater),
    getRowId,
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getSortedRowModel: getSortedRowModel(),
    manualFiltering,
    manualSorting,
    // Distinct filter list (unique values and counts, reflecting the other columns' filters).
    // With server-side filtering, local rows already match the query, so use their unique values without reapplying the other columns' filters
    getFacetedRowModel: manualFiltering ? undefined : getFacetedRowModel(),
    getFacetedUniqueValues: getFacetedUniqueValues(),
    enableRowSelection: rowSelectionMode !== false,
    enableMultiRowSelection: rowSelectionMode === 'multiple',
  });

  function updateSelection(next: RowSelectionState) {
    if (selectedRowIdsProp === undefined) setInnerSelection(next);
    if (!onSelectionChange) return;
    // Rows gone after data changed (with remote data, rows not loaded) are dropped from rows but kept in ids
    const ids = selectedIdsOf(next);
    const { rowsById } = table.getCoreRowModel();
    const selectedRows = ids.flatMap(id => (rowsById[id] ? [data[rowsById[id].index]] : []));
    onSelectionChange(selectedRows, ids);
  }

  const updateSelectAll = (next: GridSelectAllState | null) => {
    if (selectAllProp === undefined) setInnerSelectAll(next);
    onSelectAllChange?.(next, query);
  };

  // Rows from `from` to `to` in the current order. null if either is missing, or with dataSource if any row in between isn't loaded
  const rangeBetween = (fromId: string, toId: string): Row<TData>[] | null => {
    const ordered = table.getRowModel().rows;
    const from = ordered.findIndex(r => r.id === fromId);
    const to = ordered.findIndex(r => r.id === toId);
    if (from === -1 || to === -1) return null;
    const [lo, hi] = [Math.min(from, to), Math.max(from, to)];
    // dataSource: don't select only the loaded rows with gaps in between
    if (isRemote && remote.virtualIndexOf(hi) - remote.virtualIndexOf(lo) !== hi - lo) return null;
    return ordered.slice(lo, hi + 1);
  };

  // From the base selection, set the rows in range to value (while "all rows matching the query" is selected, add or remove from the deselected rows instead)
  const setRangeSelected = (range: Row<TData>[], value: boolean, base: RowSelectionState, baseSelectAll: GridSelectAllState | null) => {
    if (baseSelectAll) {
      const excluded = new Set(baseSelectAll.excludedIds);
      for (const r of range) {
        if (value) excluded.delete(r.id);
        else excluded.add(r.id);
      }
      updateSelectAll({ excludedIds: [...excluded] });
      return;
    }
    const next = { ...base };
    for (const r of range) {
      if (value) next[r.id] = true;
      else delete next[r.id];
    }
    updateSelection(next);
  };

  selectionActionsRef.current = {
    headerState: !isRemote
      ? undefined
      : remote.totalCount === 0
        ? 'none'
        : selectAllState
          ? selectAllState.excludedIds.length
            ? 'some'
            : 'all'
          : selectedIdsOf(idSelection).length
            ? 'some'
            : 'none',
    toggleRow: (rowId, shift) => {
      const target = table.getCoreRowModel().rowsById[rowId];
      if (!target) return;
      const range = (shift && anchorRowIdRef.current !== null && rangeBetween(anchorRowIdRef.current, rowId)) || [target];
      anchorRowIdRef.current = rowId;
      setRangeSelected(range, !target.getIsSelected(), rowSelection, selectAllState);
    },
    startDrag: rowId => {
      const target = table.getCoreRowModel().rowsById[rowId];
      if (!target) return;
      endDragRef.current?.();
      dragRef.current = { startId: rowId, lastId: rowId, value: !target.getIsSelected(), baseSelection: rowSelection, baseSelectAll: selectAllState, moved: false };
      const dragOver = (el: Element | null) => {
        const tr = el?.closest<HTMLElement>('tr[data-row-id]');
        if (tr && parentRef.current?.contains(tr)) selectionActionsRef.current?.dragTo(tr.dataset.rowId!);
      };
      // While near or past the top or bottom edge, scroll vertically and extend to the row under the pointer (no horizontal scrolling)
      const auto =
        parentRef.current &&
        startDragAutoScroll(parentRef.current, {
          bounds: () => autoScrollBounds(false),
          horizontal: false,
          onScroll: (x, y) => dragOver(document.elementFromPoint?.(x, y) ?? null),
          scale: () => (virtualized ? scrollScaleRef.current : 1),
        });
      const onMove = (e: MouseEvent) => {
        dragOver(e.target instanceof Element ? e.target : null);
        if (dragRef.current?.moved || isOutside(autoScrollBounds(false), e)) auto?.move(e.clientX, e.clientY);
      };
      const onUp = () => {
        endDragRef.current?.();
        // After moving to another row, the click on release doesn't toggle the pressed row again (click comes right after mouseup)
        const drag = dragRef.current;
        if (drag?.moved)
          setTimeout(() => {
            if (dragRef.current === drag) dragRef.current = null;
          });
        else dragRef.current = null;
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
      endDragRef.current = () => {
        auto?.stop();
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        parentRef.current?.classList.remove('kz-grid-drag-selecting');
        endDragRef.current = null;
      };
    },
    dragTo: rowId => {
      const drag = dragRef.current;
      if (!drag || !endDragRef.current || drag.lastId === rowId) return;
      // A range with unloaded rows in between (dataSource) is skipped and the previous range is kept
      const range = rangeBetween(drag.startId, rowId);
      if (!range) return;
      drag.lastId = rowId;
      if (!drag.moved) {
        drag.moved = true;
        // Clear any text selection started from the press, and don't select text while dragging
        window.getSelection()?.removeAllRanges();
        parentRef.current?.classList.add('kz-grid-drag-selecting');
      }
      // Same state as the pressed row. Rows that left the range (when moving back) return to their state before pressing
      anchorRowIdRef.current = rowId;
      setRangeSelected(range, drag.value, drag.baseSelection, drag.baseSelectAll);
    },
    isDragClick: () => dragRef.current?.moved === true,
    toggleAllFiltered: () => {
      // dataSource: unloaded rows can't be selected by id, so keep it as "all rows matching the query" (if some were deselected, select all again)
      if (isRemote) {
        // With zero rows there is nothing to select (only clear a remaining select-all)
        if (remote.totalCount === 0) {
          if (selectAllState) updateSelectAll(null);
          return;
        }
        if (!selectAllState && selectedIdsOf(idSelection).length) updateSelection({});
        updateSelectAll(selectAllState && !selectAllState.excludedIds.length ? null : { excludedIds: [] });
        return;
      }
      const filtered = table.getFilteredRowModel().rows;
      const value = !filtered.every(r => r.getIsSelected());
      const next = { ...rowSelection };
      for (const r of filtered) {
        if (value) next[r.id] = true;
        else delete next[r.id];
      }
      updateSelection(next);
    },
  };

  // A filter change changes what "all rows matching the query" covers, so clear select-all (sorting doesn't)
  const filtersKey = JSON.stringify(columnFilters);
  const selectAllFiltersKey = useRef(filtersKey);
  // If an id-based selection comes in from outside during select-all (e.g. a feature selected on the map), switch to it
  const idsPropKey = selectedRowIdsProp?.join('\u0000');
  const selectAllIdsKey = useRef(idsPropKey);
  useEffect(() => {
    const filtersChanged = selectAllFiltersKey.current !== filtersKey;
    const idsChanged = selectAllIdsKey.current !== idsPropKey && Boolean(idsPropKey);
    selectAllFiltersKey.current = filtersKey;
    selectAllIdsKey.current = idsPropKey;
    if (selectAllState && (filtersChanged || idsChanged)) updateSelectAll(null);
  }, [filtersKey, idsPropKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // single: a row click selects (Cmd / Ctrl+click deselects). Not changed by the second click of a double click or clicks inside the row being edited
  // multiple: only with selectOnRowClick, toggles like the checkbox (Shift for a range)
  // With selectionMode: 'cell', clicking a cell doesn't select the row (rows are selected with the checkbox and Space)
  const selectByClick = (row: Row<TData>, e: React.MouseEvent) => {
    if (cellMode || e.detail > 1 || editing?.rowId === row.id) return;
    if (rowSelectionMode === 'multiple' && selectOnRowClick) selectionActionsRef.current?.toggleRow(row.id, e.shiftKey);
    if (rowSelectionMode !== 'single') return;
    const deselect = (e.metaKey || e.ctrlKey) && row.getIsSelected();
    updateSelection(deselect ? {} : { [row.id]: true });
  };

  const { rows } = table.getRowModel();

  // Virtualization
  const parentRef = useRef<HTMLDivElement>(null);
  // Actual scrollTop × scrollScale = virtual scroll position (1 if the total row height is at most MAX_SCROLL_HEIGHT)
  const scrollScaleRef = useRef(1);
  // While scaled, recompute the top and bottom spacers on every scroll (TanStack Virtual only re-renders when the rendered row range changes,
  // so otherwise rows would move only by the actual scroll amount until the range changes, then jump)
  const [, rerenderOnScroll] = useReducer((n: number) => n + 1, 0);
  // Deferring to the next frame makes rows lag one frame behind, so render inside the scroll event (flushSync).
  // On a scroll that changes the range, TanStack Virtual re-renders on the spot; don't re-render again then
  const renderCountRef = useRef(0);
  renderCountRef.current++;
  const theadRef = useRef<HTMLTableSectionElement>(null);
  const rowVirtualizer = useVirtualizer({
    // With dataSource, all rows matching the query (one block of skeleton rows until the first response)
    count: isRemote ? (remote.totalCount ?? dataSource.blockSize ?? DEFAULT_BLOCK_SIZE) : rows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => rowHeight,
    overscan: 10,
    enabled: virtualized,
    // In entity mode row heights vary, so rendered rows are measured (measureRow). Kept by row id so measured heights follow rows when sorting moves them
    getItemKey: isEntity && !isRemote ? index => rows[index]?.id ?? index : undefined,
    observeElementOffset: (instance, cb) =>
      observeElementOffset(instance, (offset, isScrolling) => {
        const renderCount = renderCountRef.current;
        cb(offset * scrollScaleRef.current, isScrolling);
        if (scrollScaleRef.current === 1 || renderCountRef.current !== renderCount) return;
        if (isScrolling) flushSync(rerenderOnScroll);
        else rerenderOnScroll();
      }),
    scrollToFn: (offset, options, instance) =>
      elementScroll(offset / scrollScaleRef.current, { ...options, adjustments: (options.adjustments ?? 0) / scrollScaleRef.current }, instance),
  });
  // TanStack Virtual doesn't recompute row positions when estimateSize changes (and measured heights are for the previous density), so discard them when the row height changes
  const measuredRowHeight = useRef(rowHeight);
  useLayoutEffect(() => {
    if (measuredRowHeight.current === rowHeight) return;
    measuredRowHeight.current = rowHeight;
    rowVirtualizer.measure();
  }, [rowHeight, rowVirtualizer]);
  const realTotalSize = rowVirtualizer.getTotalSize();
  const scrolledHeight = Math.min(realTotalSize, MAX_SCROLL_HEIGHT);
  // Ratio at which the last row reaches the bottom edge when scrolled all the way down (rows are visible only below the header; rowsViewportHeight is measured after render)
  scrollCompressedRef.current = realTotalSize > MAX_SCROLL_HEIGHT;
  scrollScaleRef.current = realTotalSize > MAX_SCROLL_HEIGHT ? (realTotalSize - rowsViewportHeight) / (MAX_SCROLL_HEIGHT - rowsViewportHeight) : 1;

  // Turn the theme into CSS variables on the outer element. The row height held in JS by the virtualizer is the source of truth and is written to a CSS variable
  const cssVars = useMemo(() => {
    const res: Record<string, string> = { '--kz-grid-row-height': `${rowHeight}px` };
    if (!theme) return res;
    if (theme.background) res['--kz-grid-bg'] = theme.background;
    if (theme.headerBackground) res['--kz-grid-header-bg'] = theme.headerBackground;
    if (theme.headerText) res['--kz-grid-header-text'] = theme.headerText;
    if (theme.textColor) res['--kz-grid-text'] = theme.textColor;
    if (theme.borderColor) res['--kz-grid-border'] = theme.borderColor;
    if (theme.rowBorderColor) res['--kz-grid-row-border'] = theme.rowBorderColor;
    if (theme.rowHoverBackground) res['--kz-grid-row-hover'] = theme.rowHoverBackground;
    if (theme.selectedRowBackground) res['--kz-grid-row-selected'] = theme.selectedRowBackground;
    if (theme.accentColor) res['--kz-grid-accent'] = theme.accentColor;
    if (theme.fontSize) res['--kz-grid-font-size'] = theme.fontSize;
    if (theme.cellPaddingX) res['--kz-grid-cell-padding-x'] = theme.cellPaddingX;
    return res;
  }, [theme, rowHeight]);
  // Popovers rendered into body also get the theme and the CSS variables from `style` (they aren't descendants of the outer element, so these don't reach them)
  const styleVars = style ? Object.entries(style).filter(([k]) => k.startsWith('--')) : [];
  const styleVarsKey = JSON.stringify(styleVars);
  const portalStyle = useMemo(() => ({ ...cssVars, ...Object.fromEntries(styleVars) }) as React.CSSProperties, [cssVars, styleVarsKey]); // eslint-disable-line react-hooks/exhaustive-deps -- style is often passed inline, so compare by contents

  const handleSaveDefaults = () => {
    // An open editor (kept open by unparsable input) stays as is (only the column settings are saved)
    if (onSaveDefaults) {
      onSaveDefaults({
        version: 1,
        visibility: columnVisibility,
        // Left empty if not reordered (so columns added later appear at their position in the column definitions)
        order: columnOrder.length
          ? table
              .getAllLeafColumns()
              .map(c => c.id)
              .filter(id => !isSystemColumn(id))
          : [],
        pinning: { left: columnPinning.left ?? [], right: columnPinning.right ?? [] },
        sizing: columnSizing,
        density,
        filters: columnFilters,
        sorting,
      });
    }
  };

  const editorProps = (row: Row<TData>, colId: string, colDef: KazamapColumnDef<TData>): CellEditorProps<TData> => ({
    value: row.getValue(colId),
    rowId: row.id,
    row: data[row.index],
    column: colDef,
    columnId: colId,
    title: titleOf(colDef, colId),
    multiline: isEntity && Boolean(colDef.wrap),
    // An in-cell editor keeps the same props until the row re-renders, so commits go to this render's commitEdit
    onCommit: v => rowApiRef.current.commitEdit(row.id, colId, v),
    onCancel: cancelEdit,
    gridElement: wrapperRef.current,
    getColumnValues: scope => (scope === 'all' ? table.getCoreRowModel() : table.getRowModel()).rows.map(r => ({ rowId: r.id, value: r.getValue(colId) })),
  });

  // true if an editor is open (for an in-cell editor, focus goes back to its input). So the draft of an editor kept open by unparsable input
  // isn't silently discarded by editing another cell or a key action. false if virtual scrolling removed the row and the editor with it
  const focusOpenEditor = () => {
    if (!editing) return false;
    const column = table.getColumn(editing.colId);
    if (!column) return false;
    if (handlerOf(column.columnDef as KazamapColumnDef<TData>)?.editorPlacement === 'grid') return true;
    const td = parentRef.current?.querySelector(`tr[data-row-id="${CSS.escape(editing.rowId)}"] td[data-column-id="${CSS.escape(editing.colId)}"]`);
    if (!td) return false;
    td.querySelector<HTMLElement>('input, textarea, select')?.focus({ preventScroll: true });
    return true;
  };
  const startEdit = (rowId: string, colId: string) => {
    if (focusOpenEditor()) return;
    setEditing({ rowId, colId });
  };

  // With virtual scrolling in entity mode, measure the height of rendered rows (the row at data-index)
  const measureRow = isEntity && virtualized ? rowVirtualizer.measureElement : undefined;

  // "Edges" for auto-scrolling while dragging (screen coordinates). Top is the bottom of the header, bottom is the top of the horizontal scrollbar.
  // With pinned, the edges are the inner sides of the left and right pinned columns (the range can't extend into areas hidden under pinned columns)
  const autoScrollBounds = (pinned: boolean): AutoScrollBounds => {
    const el = parentRef.current;
    if (!el) return { top: 0, bottom: 0, left: 0, right: 0 };
    const rect = el.getBoundingClientRect();
    const top = rect.top + el.clientTop;
    const left = rect.left + el.clientLeft;
    return {
      top: top + (theadRef.current?.offsetHeight ?? 0),
      bottom: top + el.clientHeight,
      left: left + (pinned ? table.getLeftTotalSize() : 0),
      right: left + el.clientWidth - (pinned ? table.getRightTotalSize() : 0),
    };
  };
  const isOutside = (b: AutoScrollBounds, e: MouseEvent) => e.clientY < b.top || e.clientY > b.bottom || e.clientX < b.left || e.clientX > b.right;

  // Dragging from a pressed cell makes a range from that cell to the cell under the pointer (releasing without moving is a plain click; double-click editing still works)
  const startCellDrag = (start: { rowId: string; colId: string }) => {
    endCellDragRef.current?.();
    const drag = { start, lastKey: `${start.rowId}\u0000${start.colId}`, moved: false };
    cellDragRef.current = drag;
    const dragOver = (el: Element | null) => {
      const td = el?.closest<HTMLElement>('td[data-column-id]');
      const tr = td?.closest<HTMLElement>('tr[data-row-id]');
      if (!td || !tr || !parentRef.current?.contains(tr)) return;
      const colId = td.dataset.columnId!;
      const rowId = tr.dataset.rowId!;
      const key = `${rowId}\u0000${colId}`;
      if (isSystemColumn(colId) || key === drag.lastKey) return;
      drag.lastKey = key;
      if (!drag.moved) {
        drag.moved = true;
        // Clear any text selection started from the press, and don't select text while dragging
        window.getSelection()?.removeAllRanges();
        parentRef.current?.classList.add('kz-grid-drag-selecting');
        setRangeAnchor(drag.start);
      }
      lastActiveIndexRef.current = navIndexOf(rowId);
      setActiveCell({ rowId, colId });
    };
    // While near or past an edge, scroll in any direction and extend to the cell under the pointer
    const auto =
      parentRef.current &&
      startDragAutoScroll(parentRef.current, {
        bounds: () => autoScrollBounds(true),
        // When extending vertically over a pinned column, stay on the pinned column's cells (don't snap to unpinned columns)
        probe: () => autoScrollBounds(false),
        horizontal: true,
        onScroll: (x, y) => dragOver(document.elementFromPoint?.(x, y) ?? null),
        scale: () => (virtualized ? scrollScaleRef.current : 1),
      });
    const onMove = (e: MouseEvent) => {
      dragOver(e.target instanceof Element ? e.target : null);
      // A small move over the pressed cell (a click on an edge row) doesn't scroll. When a pinned column cell is pressed, don't scroll until the pointer leaves the viewport
      if (drag.moved || isOutside(autoScrollBounds(false), e)) auto?.move(e.clientX, e.clientY);
    };
    const onUp = () => {
      endCellDragRef.current?.();
      // After moving, the click on release isn't treated as a click (a row click if on the same row; click comes right after mouseup)
      if (drag.moved)
        setTimeout(() => {
          if (cellDragRef.current === drag) cellDragRef.current = null;
        });
      else cellDragRef.current = null;
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    endCellDragRef.current = () => {
      auto?.stop();
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      parentRef.current?.classList.remove('kz-grid-drag-selecting');
      endCellDragRef.current = null;
    };
  };

  // Actions from rows (GridRow). Replaced on every render (rows get a ref, so changes here don't re-render rows)
  const rowApi: GridRowApi<TData> = {
    selectByClick,
    onRowClick,
    onRowHover,
    onGeometryFocus,
    focusViewport: () => parentRef.current?.focus({ preventScroll: true }),
    hasRowMenu: original => Boolean(rowActions?.some(a => !a.hidden?.(original))),
    openRowMenu: (rowId, x, y) => setRowMenu({ rowId, x, y }),
    cellMouseDown: (rowId, colId, e) => {
      pendingActiveRef.current = null;
      // Remember the pressed row's position (key actions after the row is removed or evicted go back to the same position)
      lastActiveIndexRef.current = navIndexOf(rowId);
      const cell = { rowId, colId };
      if (!cellMode) {
        setActiveCell(cell);
        return;
      }
      // A right click inside the range keeps the range (and opens the row actions menu)
      if (e.button !== 0) {
        if (!isInRange(rowId, colId)) {
          setRangeAnchor(null);
          setActiveCell(cell);
        }
        return;
      }
      // Shift+click: from the focused cell (or the range anchor, if any) to the pressed cell. The default is prevented to avoid selecting text, so focus moves to the viewport
      if (e.shiftKey && activeCell) {
        e.preventDefault();
        parentRef.current?.focus({ preventScroll: true });
        setRangeAnchor(a => a ?? activeCell);
        setActiveCell(cell);
        return;
      }
      setRangeAnchor(null);
      setActiveCell(cell);
      // Pressing a button or input inside a cell (zoom to geometry, an editor, etc.) doesn't start a drag range selection
      const target = e.target as HTMLElement;
      if (target.closest('input, textarea, select, button, a, [contenteditable="true"]')) return;
      startCellDrag(cell);
    },
    isCellDragClick: () => cellDragRef.current?.moved === true,
    cellHover: (rowId, colId, original) => onCellHover?.({ rowId, columnId: colId, row: original }),
    cellLeave: related => {
      if (!onCellHover) return;
      // Moving to a neighboring cell (in the row) is reported by its mouseenter, so don't send null in between
      const td = related instanceof Element ? related.closest<HTMLElement>('td[data-column-id]') : null;
      if (td && !isSystemColumn(td.dataset.columnId!) && td.closest('tr[data-row-id]') && parentRef.current?.contains(td)) return;
      onCellHover(null);
    },
    startEdit,
    commitEdit,
    editorProps,
  };
  const rowApiRef = useRef(rowApi);
  rowApiRef.current = rowApi;

  // The row actions column's content depends on rowActions (often passed inline). The buttons shown and whether they are enabled are turned into a string, so only changed rows re-render
  const actionsKeyOf = (original: TData) =>
    hasActions
      ? (rowActions as GridRowAction<TData>[]).map(a => (a.menuOnly ? '' : a.hidden?.(original) ? '-' : `${a.label}${a.disabled?.(original) ? ':d' : ''}`)).join('\u0000')
      : '';

  // rowIndex is the row's position in the current order (the same as virtualIndex with virtual scrolling)
  const renderRow = (row: Row<TData>, virtualIndex?: number, rowIndex = virtualIndex ?? 0) => {
    const original = data[row.index];
    const inRange = cellRange !== null && rowIndex >= cellRange.rowLo && rowIndex <= cellRange.rowHi;
    return (
      <GridRow
        key={row.id}
        row={row}
        original={original}
        rowIndex={rowIndex}
        virtualIndex={virtualIndex}
        isSelected={row.getIsSelected()}
        isHovered={row.id === hoveredRowId}
        activeColId={activeCell?.rowId === row.id ? activeCell.colId : null}
        editingColId={editing?.rowId === row.id ? editing.colId : null}
        rangeColIds={inRange ? rangeColIds : null}
        rangeTop={inRange && rowIndex === cellRange.rowLo}
        rangeBottom={inRange && rowIndex === cellRange.rowHi}
        rowEdits={edits[row.id]}
        // The user's functions are called on every render; only rows whose result (a string) changed re-render
        className={getRowClassName?.(original, row.id) ?? ''}
        actionsKey={actionsKeyOf(original)}
        config={rowConfig}
      />
    );
  };

  // Headers can be dragged only among pinned columns or among unpinned columns, and within the same column group (a group header moves the whole group).
  // Column groups that mix pinned and unpinned columns (only some pinned) don't move
  type AnyColumn = Column<TData, unknown>;
  const pinSideOf = (column: AnyColumn) => {
    const sides = new Set(column.getLeafColumns().map(c => c.getIsPinned()));
    return sides.size === 1 ? [...sides][0] : undefined;
  };
  const canDragHeader = (column: AnyColumn) => enableColumnReorder && !isSystemColumn(column.id) && pinSideOf(column) !== undefined;
  // From the hovered header, decide the target (a column with the same parent as the one being moved; over a column inside a column group, that group)
  const headerDropTargetOf = (dragged: AnyColumn, hovered: AnyColumn | undefined) => {
    let target = hovered;
    while (target && target.parent !== dragged.parent) target = target.parent;
    if (!target || target === dragged || isSystemColumn(target.id) || pinSideOf(target) !== pinSideOf(dragged)) return undefined;
    return target;
  };
  const moveHeader = (draggedId: string, targetId: string, position: DropPosition) => {
    const dragged = table.getColumn(draggedId);
    const target = table.getColumn(targetId);
    if (!dragged || !target) return;
    const ids = dragged.getLeafColumns().map(c => c.id);
    const targetIds = target.getLeafColumns().map(c => c.id);
    const side = pinSideOf(dragged);
    // Pinned columns are ordered by pinning order (columnPinning), unpinned columns by columnOrder
    if (side) table.setColumnPinning(prev => ({ ...prev, [side]: moveColumns(prev[side] ?? [], ids, targetIds, position) }));
    else
      setColumnOrder(
        moveColumns(
          table.getAllLeafColumns().map(c => c.id),
          ids,
          targetIds,
          position,
        ),
      );
  };
  const endHeaderDrag = () => {
    setHeaderDrag(null);
    setHeaderDrop(null);
  };
  const visibleLeavesOf = (column: AnyColumn) => column.getLeafColumns().filter(c => c.getIsVisible());
  // The insertion line is shown on every header at the target column's (group's) edge (the group header and its edge column)
  const headerDropColumn = headerDrop ? table.getColumn(headerDrop.id) : undefined;
  const edgeLeafOf = (column: AnyColumn) => {
    const leaves = visibleLeavesOf(column);
    return headerDrop?.position === 'before' ? leaves[0] : leaves[leaves.length - 1];
  };
  const headerDropEdge = headerDropColumn && edgeLeafOf(headerDropColumn);
  const headerDropClassOf = (column: AnyColumn) => {
    if (!headerDrop || !headerDropEdge) return '';
    let c: AnyColumn | undefined = column;
    while (c && c !== headerDropColumn) c = c.parent;
    return c && edgeLeafOf(column) === headerDropEdge ? ` kz-grid-th-drop-${headerDrop.position}` : '';
  };

  // As with headers and cells, pinned columns come first (getVisibleLeafColumns follows columnOrder and doesn't move pinned columns first)
  const leftColumns = table.getLeftVisibleLeafColumns();
  const centerColumns = table.getCenterVisibleLeafColumns();
  const rightColumns = table.getRightVisibleLeafColumns();
  const leafColumns = useMemo(() => [...leftColumns, ...centerColumns, ...rightColumns], [leftColumns, centerColumns, rightColumns]);
  // Pinned column class and sticky position. The position depends on pinned column widths, but TanStack's column array keeps the same reference when widths change,
  // so compare its contents as a string (changing an unpinned column's width doesn't re-render rows)
  const pinnedCells = leafColumns.map(pinnedCellProps);
  const pinnedKey = pinnedCells.map(p => `${p.className}:${p.style.left ?? ''}:${p.style.right ?? ''}`).join('|');
  const pinnedOf = useMemo(() => new Map(leafColumns.map((c, i) => [c.id, pinnedCells[i]])), [leafColumns, pinnedKey]); // eslint-disable-line react-hooks/exhaustive-deps -- pinnedCells is compared by pinnedKey

  // dataSource rows not loaded yet. Same height as a row so nothing shifts when they arrive
  const renderSkeletonRow = (virtualIndex: number) => (
    <tr
      key={`skeleton-${virtualIndex}`}
      ref={measureRow}
      data-index={virtualIndex}
      className="kz-grid-row kz-grid-row-skeleton"
      role="row"
      aria-rowindex={headerRowCount + virtualIndex + 1}
      aria-busy="true"
    >
      {leafColumns.map((column, i) => {
        const pinned = pinnedCells[i];
        const colDef = column.columnDef as KazamapColumnDef<TData>;
        return (
          <td key={column.id} role={cellRole} aria-colindex={i + 1} className={`kz-grid-td ${pinned.className}`} style={{ ...pinned.style, ...colDef.cellStyle }}>
            {!isSystemColumn(column.id) && <span className="kz-grid-skeleton" />}
          </td>
        );
      })}
    </tr>
  );

  // Rows of a dataSource block that failed to load. The message and button stay at the left edge when scrolling horizontally
  const renderErrorRow = (virtualIndex: number) => (
    <tr
      key={`error-${virtualIndex}`}
      ref={measureRow}
      data-index={virtualIndex}
      className="kz-grid-row kz-grid-row-error"
      role="row"
      aria-rowindex={headerRowCount + virtualIndex + 1}
    >
      <td colSpan={leafColumns.length} role={cellRole} aria-colindex={1} className="kz-grid-td kz-grid-td-error">
        <span className="kz-grid-row-error-content">
          {m.dataSource.loadFailed}
          <button type="button" className="kz-grid-row-error-retry" tabIndex={-1} onClick={() => void remote.retry()}>
            {m.dataSource.retry}
          </button>
        </span>
      </td>
    </tr>
  );

  // The editorPlacement: 'grid' editor (rendered outside the cell so it stays when virtual scrolling removes the row).
  // It doesn't close when the row disappears because of a query change, refresh or data replacement (the draft isn't silently discarded). While the row is gone, it renders with the last props
  const gridEditor = (() => {
    if (!editing) {
      gridEditorRef.current = null;
      return null;
    }
    const column = table.getColumn(editing.colId);
    if (!column) return null;
    const colDef = column.columnDef as KazamapColumnDef<TData>;
    const handler = handlerOf(colDef);
    if (handler?.editorPlacement !== 'grid' || !handler.editor) return null;
    const key = `${editing.rowId}:${editing.colId}`;
    const row = table.getCoreRowModel().rowsById[editing.rowId];
    const props = row ? editorProps(row, editing.colId, colDef) : gridEditorRef.current?.key === key ? gridEditorRef.current.props : undefined;
    if (!props) return null;
    gridEditorRef.current = { key, props };
    const Editor = handler.editor;
    return <Editor key={key} {...props} />;
  })();

  const allVirtualItems = rowVirtualizer.getVirtualItems();
  // Top and bottom spacers. While scaled, shift them so the row at the virtual scroll position sits at the actual scrollTop
  // (rows for which the top spacer would be negative near the start are above the top of the content, so aren't rendered)
  const virtualOffset = rowVirtualizer.scrollOffset ?? 0;
  let topSpacer = (allVirtualItems[0]?.start ?? 0) - virtualOffset * (1 - 1 / scrollScaleRef.current);
  let skipped = 0;
  while (topSpacer < 0 && skipped < allVirtualItems.length) topSpacer += allVirtualItems[skipped++].size;
  const virtualItems = skipped ? allVirtualItems.slice(skipped) : allVirtualItems;
  const renderedHeight = (virtualItems[virtualItems.length - 1]?.end ?? 0) - (virtualItems[0]?.start ?? 0);
  const bottomSpacer = Math.max(0, scrolledHeight - topSpacer - renderedHeight);

  // Load the blocks in the visible range (including overscan)
  const firstVisible = virtualItems[0]?.index ?? 0;
  const lastVisible = virtualItems[virtualItems.length - 1]?.index ?? 0;
  useEffect(() => {
    remote.setRange(firstVisible, lastVisible);
  }, [firstVisible, lastVisible]); // eslint-disable-line react-hooks/exhaustive-deps -- setRange is recreated on every render

  // Notify when the query changes, and scroll back to the top when the server filters or sorts (after the first render, only notify)
  const onQueryChangeRef = useRef(onQueryChange);
  onQueryChangeRef.current = onQueryChange;
  const firstQueryKey = useRef(queryKey);
  useEffect(() => {
    onQueryChangeRef.current?.(query);
    if (queryKey === firstQueryKey.current) return;
    firstQueryKey.current = queryKey;
    if ((manualFiltering || manualSorting) && parentRef.current) parentRef.current.scrollTop = 0;
  }, [queryKey]); // eslint-disable-line react-hooks/exhaustive-deps -- query is compared by queryKey

  // Compute scrollTop from a row position. With scaled scrolling, TanStack Virtual's scrollToIndex
  // clamps the target to the actual scrollHeight, so it isn't used. At virtual position v, the top of row S is S - v below the header.
  // virtualIndex is the virtual scroll index (without virtual scrolling, the rendered row is found by rowId)
  const scrollToVirtual = (virtualIndex: number, rowId: string | undefined, align: 'start' | 'center' | 'end' | 'auto') => {
    const el = parentRef.current;
    if (!el) return false;
    const theadHeight = theadRef.current?.offsetHeight ?? 0;
    const viewHeight = el.clientHeight - theadHeight;
    const scrollTopOf = () => {
      // Top of the row (from below the header) and its height. With virtual scrolling, the measured (entity) or fixed height; otherwise the rendered row
      let start: number;
      let size: number;
      if (virtualized) {
        const item = rowVirtualizer.measurementsCache[virtualIndex];
        start = item?.start ?? virtualIndex * rowHeight;
        size = item?.size ?? rowHeight;
      } else {
        const tr = rowId === undefined ? null : el.querySelector<HTMLElement>(`tr[data-row-id="${CSS.escape(rowId)}"]`);
        if (!tr) return undefined;
        start = tr.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop - theadHeight;
        size = tr.offsetHeight;
      }
      const scale = virtualized ? scrollScaleRef.current : 1;
      const current = el.scrollTop * scale;
      const end = start + size - viewHeight;
      const target =
        align === 'start'
          ? start
          : align === 'end'
            ? end
            : align === 'center'
              ? start + (size - viewHeight) / 2
              : // auto: don't move if already visible; otherwise align to the nearer edge
                start < current
                ? start
                : end > current
                  ? end
                  : current;
      const maxVirtual = virtualized ? rowVirtualizer.getTotalSize() - viewHeight : el.scrollHeight - el.clientHeight;
      return Math.max(0, Math.min(target, maxVirtual)) / scale;
    };
    const first = scrollTopOf();
    if (first === undefined) return false;
    if (Math.abs(first - el.scrollTop) > 0.5) el.scrollTop = first;
    // In entity mode, heights of rows not rendered yet are estimates (the minimum height). Rendering and measuring the rows before the target shifts the position, so keep realigning until it settles
    if (measureRow) {
      let tries = 0;
      const settle = () => {
        const next = scrollTopOf();
        if (next === undefined || ++tries > 10) return;
        if (Math.abs(next - el.scrollTop) > 1) el.scrollTop = next;
        requestAnimationFrame(settle);
      };
      requestAnimationFrame(settle);
    }
    return true;
  };

  // Rows (with dataSource, virtual row indexes; undefined for unloaded rows) and columns (excluding the selection and actions columns) reachable by keyboard navigation
  const navColumns = leafColumns.filter(c => !isSystemColumn(c.id));
  const navRowCount = isRemote ? (remote.totalCount ?? 0) : rows.length;
  const navRowAt = (index: number): Row<TData> | undefined => (isRemote ? rows[remote.indexOf(index)] : rows[index]);
  const navIndexOf = (rowId: string) => {
    const i = rows.findIndex(r => r.id === rowId);
    return i === -1 || !isRemote ? i : remote.virtualIndexOf(i);
  };

  // Row index of the range anchor. With dataSource, when the range is extended far enough that the anchor row is no longer loaded, the range is kept at its last seen position
  // (only while the query is the same; when it changes, row positions change, so there is no range unless the anchor row is loaded).
  // The focused cell's row is also remembered (so a Shift+click after scrolling far from the pressed row uses it as the anchor)
  const knownIndexRef = useRef<{ queryKey: string; byId: Map<string, number> }>({ queryKey, byId: new Map() });
  if (knownIndexRef.current.queryKey !== queryKey) knownIndexRef.current = { queryKey, byId: new Map() };
  const knownIndexOf = (rowId: string | undefined) => {
    if (rowId === undefined) return -1;
    const known = knownIndexRef.current.byId;
    const index = navIndexOf(rowId);
    if (index === -1) return isRemote ? (known.get(rowId) ?? -1) : -1;
    known.set(rowId, index);
    return index;
  };
  const activeKnownIndex = cellMode ? knownIndexOf(activeCell?.rowId) : -1;
  const rangeAnchorIndex = cellMode ? knownIndexOf(rangeAnchor?.rowId) : -1;
  // Only the current anchor and the focused cell's row are remembered
  if (knownIndexRef.current.byId.size > 2) {
    for (const id of knownIndexRef.current.byId.keys()) if (id !== activeCell?.rowId && id !== rangeAnchor?.rowId) knownIndexRef.current.byId.delete(id);
  }
  // The cell range (rows as keyboard navigation row indexes, columns as positions in navColumns; no range if a row or column at its edge is gone)
  const cellRange =
    cellMode && rangeAnchor && activeCell
      ? rangeBoundsOf(
          rangeAnchorIndex,
          navColumns.findIndex(c => c.id === rangeAnchor.colId),
          activeKnownIndex,
          navColumns.findIndex(c => c.id === activeCell.colId),
        )
      : null;
  const isInRange = (rowId: string, colId: string) => {
    if (!cellRange) return false;
    const r = navIndexOf(rowId);
    const c = navColumns.findIndex(col => col.id === colId);
    return r >= cellRange.rowLo && r <= cellRange.rowHi && c >= cellRange.colLo && c <= cellRange.colHi;
  };
  // Column ids of the range. Every row in the range gets the same array (recreated only when the columns change, so rows don't re-render)
  const rangeColKey = cellRange
    ? navColumns
        .slice(cellRange.colLo, cellRange.colHi + 1)
        .map(c => c.id)
        .join('\u0000')
    : '';
  const rangeColIds = useMemo(() => (rangeColKey ? rangeColKey.split('\u0000') : null), [rangeColKey]);
  // Rows of the range (undefined for rows not loaded with dataSource)
  const rangeRows = () => {
    const res: (Row<TData> | undefined)[] = [];
    if (cellRange) for (let i = cellRange.rowLo; i <= cellRange.rowHi; i++) res.push(navRowAt(i));
    return res;
  };
  // Notify when the range changes (when its corner cells, its rows' positions, or its columns change)
  const onCellRangeChangeRef = useRef(onCellRangeChange);
  onCellRangeChangeRef.current = onCellRangeChange;
  const cellRangeKey =
    cellRange && rangeAnchor && activeCell
      ? [rangeAnchor.rowId, rangeAnchor.colId, activeCell.rowId, activeCell.colId, cellRange.rowLo, cellRange.rowHi, rangeColKey].join('\u0001')
      : '';
  const notifiedRangeKey = useRef('');
  useEffect(() => {
    if (notifiedRangeKey.current === cellRangeKey) return;
    notifiedRangeKey.current = cellRangeKey;
    const notify = onCellRangeChangeRef.current;
    if (!notify) return;
    if (!cellRange || !rangeAnchor || !activeCell || !rangeColIds) {
      notify(null);
      return;
    }
    const range: GridCellRange = {
      anchor: { rowId: rangeAnchor.rowId, columnId: rangeAnchor.colId },
      focus: { rowId: activeCell.rowId, columnId: activeCell.colId },
      columnIds: rangeColIds,
      rowIds: rangeRows().flatMap(r => (r ? [r.id] : [])),
    };
    notify(range);
  }, [cellRangeKey]); // eslint-disable-line react-hooks/exhaustive-deps -- the range is compared by cellRangeKey

  const scrollToRow = (rowId: string, align: 'start' | 'center' | 'end' | 'auto' = 'center') => {
    const index = navIndexOf(rowId);
    return index !== -1 && scrollToVirtual(index, rowId, align);
  };

  // Scroll horizontally so an unpinned column isn't hidden behind pinned columns
  const scrollColumnIntoView = (colId: string) => {
    const el = parentRef.current;
    const column = table.getColumn(colId);
    if (!el || !column || column.getIsPinned()) return;
    const start = column.getStart('center');
    const end = start + column.getSize();
    const viewWidth = el.clientWidth - table.getLeftTotalSize() - table.getRightTotalSize();
    if (start < el.scrollLeft) el.scrollLeft = start;
    else if (end > el.scrollLeft + viewWidth) el.scrollLeft = Math.min(start, end - viewWidth);
  };

  // Focus a cell and scroll it into view
  const moveActive = (index: number, colId: string) => {
    if (!navRowCount) return;
    const target = Math.max(0, Math.min(index, navRowCount - 1));
    const row = navRowAt(target);
    // A dataSource row not loaded yet: scroll there and focus it once it arrives (the useEffect below)
    pendingActiveRef.current = row ? null : { index: target, colId };
    lastActiveIndexRef.current = target;
    if (row) setActiveCell({ rowId: row.id, colId });
    scrollToVirtual(target, row?.id, 'auto');
    scrollColumnIntoView(colId);
  };
  useEffect(() => {
    const pending = pendingActiveRef.current;
    const row = pending && navRowAt(pending.index);
    // Drop the pending focus for a block that failed to load or a position with no row after loading (so focus doesn't jump when it is reloaded later)
    if (pending && !row && isRemote && (remote.isFailed(pending.index) || remote.isMissing(pending.index))) pendingActiveRef.current = null;
    if (!pending || !row) return;
    pendingActiveRef.current = null;
    setActiveCell({ rowId: row.id, colId: pending.colId });
  });

  // First visible row (the starting point when entering by keyboard without focus)
  const firstVisibleIndex = () => {
    const el = parentRef.current;
    const top = theadRef.current?.getBoundingClientRect().bottom ?? 0;
    const tr = el && [...el.querySelectorAll<HTMLElement>('tr[data-row-id]')].find(r => r.getBoundingClientRect().bottom > top + 1);
    return Math.max(0, tr?.dataset.rowId === undefined ? 0 : navIndexOf(tr.dataset.rowId));
  };

  const openRowMenuAtCell = (row: Row<TData>, colId: string) => {
    const el = parentRef.current;
    if (!el || !rowActions?.some(a => !a.hidden?.(data[row.index]))) return;
    const td = el.querySelector(`tr[data-row-id="${CSS.escape(row.id)}"] td[data-column-id="${CSS.escape(colId)}"]`);
    const rect = (td ?? el).getBoundingClientRect();
    menuKeyAtRef.current = Date.now();
    setRowMenu({ rowId: row.id, x: rect.left + 8, y: td ? rect.bottom - 4 : rect.top + 8 });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    // Keys inside inputs, checkboxes and editors aren't handled (focus is held by the scroll viewport)
    if (!keyboardNavigation || e.target !== e.currentTarget || isComposingKey(e)) return;
    // While an editor is open, don't move or change the cells behind it (keys go to the editor; Tab is left alone)
    if (focusOpenEditor()) {
      if (e.key !== 'Tab') e.preventDefault();
      return;
    }
    const rowIndex = activeCell ? navIndexOf(activeCell.rowId) : -1;
    const colIndex = activeCell ? navColumns.findIndex(c => c.id === activeCell.colId) : -1;
    const row = rowIndex === -1 || colIndex === -1 ? undefined : navRowAt(rowIndex);
    const original = row && data[row.index];
    if (row) lastActiveIndexRef.current = rowIndex;
    onCellKeyDown?.(e, row && activeCell ? { rowId: row.id, columnId: activeCell.colId, row: original as TData } : null);
    if (e.defaultPrevented || !navColumns.length || !navRowCount) return;
    if (cellMode && row && matchesKey('Mod+v', e)) {
      catchPaste();
      return;
    }

    // Look up row actions (shortcut) and the default actions (keyBindings) together. In the middle of a key sequence, wait for the next key
    const resolved = resolveKey<GridRowAction<TData> | GridKeyAction>(e, [...(rowActions ?? []).map(a => [a, a.shortcut] as const), ...keyEntries]);
    if (resolved.pending) {
      e.preventDefault();
      return;
    }
    const shortcuts = resolved.matched.filter((x): x is GridRowAction<TData> => typeof x !== 'string');
    // Row action keys (they win over a default action with the same key)
    const shortcut = row && shortcuts.find(a => !a.hidden?.(original as TData));
    if (row && shortcut) {
      e.preventDefault();
      if (!shortcut.disabled?.(original as TData)) shortcut.onClick(original as TData, row.id);
      return;
    }

    const actions = resolved.matched.filter((x): x is GridKeyAction => typeof x === 'string');
    const activeColDef = colIndex === -1 ? undefined : (navColumns[colIndex].columnDef as KazamapColumnDef<TData>);
    const editableCell = Boolean(row && activeCell && activeColDef && canEdit(activeColDef, activeCell.colId, original as TData));
    // Space: toggles the value in an editable boolean cell, otherwise selects the row
    const action = editableCell && activeColDef?.dataType === 'boolean' && actions.includes('toggleValue') ? 'toggleValue' : actions.find(a => a !== 'toggleValue');
    // Undo / redo work even without a focused cell
    if (action === 'undo' || action === 'redo') {
      e.preventDefault();
      replayHistory(action);
      return;
    }
    // If the focused row is gone (deleted or filtered out), do nothing and move focus to the row now at the same position (so a repeated Delete etc. doesn't hit another row)
    if (!row && activeCell && colIndex !== -1 && lastActiveIndexRef.current !== null && !pendingActiveRef.current) {
      if ((!action || action === 'clearRange') && !shortcuts.length) return;
      e.preventDefault();
      moveActive(lastActiveIndexRef.current, activeCell.colId);
      return;
    }
    if (!action) return;
    const lastCol = navColumns.length - 1;
    const lastRow = navRowCount - 1;
    const page = Math.max(1, Math.floor((e.currentTarget.clientHeight - (theadRef.current?.offsetHeight ?? 0)) / rowHeight) - 1);
    const colId = (i: number) => navColumns[Math.max(0, Math.min(i, lastCol))].id;

    // From no focus: move actions go to the first column of the first visible row (other actions do nothing)
    if (!row || !activeCell) {
      if (/^(move|page|nextCell|prevCell)/.test(action)) {
        e.preventDefault();
        moveActive(
          action === 'moveLast' || action === 'moveBottom' ? lastRow : action === 'moveFirst' || action === 'moveTop' ? 0 : firstVisibleIndex(),
          colId(action === 'moveLast' ? lastCol : 0),
        );
      }
      return;
    }

    const moves: Partial<Record<GridKeyAction, () => void>> = {
      moveUp: () => moveActive(rowIndex - 1, colId(colIndex)),
      moveDown: () => moveActive(rowIndex + 1, colId(colIndex)),
      moveLeft: () => moveActive(rowIndex, colId(colIndex - 1)),
      moveRight: () => moveActive(rowIndex, colId(colIndex + 1)),
      moveRowStart: () => moveActive(rowIndex, colId(0)),
      moveRowEnd: () => moveActive(rowIndex, colId(lastCol)),
      moveTop: () => moveActive(0, colId(colIndex)),
      moveBottom: () => moveActive(lastRow, colId(colIndex)),
      moveFirst: () => moveActive(0, colId(0)),
      moveLast: () => moveActive(lastRow, colId(lastCol)),
      pageUp: () => moveActive(rowIndex - page, colId(colIndex)),
      pageDown: () => moveActive(rowIndex + page, colId(colIndex)),
    };
    const move = moves[action];
    if (move) {
      e.preventDefault();
      setRangeAnchor(null);
      move();
      return;
    }
    // Extend the range: move with the cell before moving as the anchor (keeping the existing anchor if there is a range). Does nothing in 'row'
    const extend = EXTEND_ACTIONS[action];
    if (extend) {
      if (!cellMode) return;
      e.preventDefault();
      setRangeAnchor(a => a ?? { rowId: row.id, colId: activeCell.colId });
      moves[extend]?.();
      return;
    }

    if (action === 'nextCell' || action === 'prevCell') {
      const step = action === 'nextCell' ? 1 : -1;
      const nextCol = colIndex + step;
      const wrap = nextCol < 0 || nextCol > lastCol;
      const nextRow = rowIndex + (wrap ? step : 0);
      // Don't stop at the grid's edge, so Tab can leave the grid
      if (nextRow < 0 || nextRow > lastRow) return;
      e.preventDefault();
      setRangeAnchor(null);
      moveActive(nextRow, colId(wrap ? (step === 1 ? 0 : lastCol) : nextCol));
      return;
    }

    // Clear the range, leaving only the focused cell. Without a range the key isn't stopped (so it doesn't block Esc closing a dialog, etc.)
    if (action === 'clearRange') {
      if (!cellRange) return;
      e.preventDefault();
      setRangeAnchor(null);
      return;
    }

    const colDef = activeColDef as KazamapColumnDef<TData>;
    if (action === 'copyCell') {
      // When text is selected, leave it to the browser's copy
      if (window.getSelection()?.toString()) return;
      e.preventDefault();
      // A cell range is copied as TSV. A range spanning unloaded dataSource rows isn't copied (rather than silently copying only some rows)
      if (cellRange) {
        const rangeRowList = rangeRows();
        if (rangeRowList.some(r => !r)) return;
        const cols = navColumns.slice(cellRange.colLo, cellRange.colHi + 1);
        const text = toTsv(
          rangeRowList.map(r =>
            cols.map(c => {
              const def = c.columnDef as KazamapColumnDef<TData>;
              return copyTextOf(r!.getValue(c.id), def, handlerOf(def));
            }),
          ),
        );
        void navigator.clipboard?.writeText(text).catch(() => {});
        return;
      }
      // Insecure pages (http) have no clipboard. Failures from missing permission are swallowed too
      void navigator.clipboard?.writeText(copyTextOf(row.getValue(activeCell.colId), colDef, handlerOf(colDef))).catch(() => {});
      return;
    }

    e.preventDefault();
    if (action === 'edit') {
      // Don't open on auto-repeat (so the opened editor isn't closed by the repeated Enter and reopened over and over)
      if (e.repeat) return;
      setRangeAnchor(null);
      const value = row.getValue(activeCell.colId);
      if (editableCell) setEditing({ rowId: row.id, colId: activeCell.colId });
      else if (colDef.dataType === 'geometry' && value !== null && value !== undefined) {
        onGeometryFocus?.({ value, rowId: row.id, columnId: activeCell.colId, row: original as TData });
      }
    } else if (action === 'clearCell') {
      if (cellRange) {
        // Range: skip cells that aren't editable or can't be cleared, and clear the rest together. The range is kept (so copy and paste can follow).
        // A range spanning unloaded dataSource rows does nothing (rather than silently clearing only some rows)
        const rangeRowList = rangeRows();
        if (rangeRowList.some(r => !r)) return;
        const cols = navColumns.slice(cellRange.colLo, cellRange.colHi + 1);
        commitEdits(
          rangeRowList.flatMap(r =>
            cols.flatMap(c => {
              const def = c.columnDef as KazamapColumnDef<TData>;
              const empty = canEdit(def, c.id, data[r!.index]) ? emptyValueOf(def) : undefined;
              return empty ? [{ rowId: r!.id, colId: c.id, value: empty.value }] : [];
            }),
          ),
        );
        return;
      }
      const empty = editableCell ? emptyValueOf(colDef) : undefined;
      if (empty) commitEdit(row.id, activeCell.colId, empty.value);
    } else if (action === 'toggleValue') {
      commitEdit(row.id, activeCell.colId, writeBoolean(nextBoolean(readBoolean(row.getValue(activeCell.colId), colDef), Boolean(colDef.nullable)), colDef));
    } else if (action === 'toggleSelect' || action === 'selectRange') {
      if (rowSelectionMode === 'multiple') selectionActionsRef.current?.toggleRow(row.id, action === 'selectRange');
      else if (rowSelectionMode === 'single') updateSelection(row.getIsSelected() ? {} : { [row.id]: true });
    } else if (action === 'openRowMenu') {
      openRowMenuAtCell(row, activeCell.colId);
    }
  };

  // Paste ('cell' Mod+V). Pastes the clipboard TSV at its own size, from the focused cell without a range, or from the range's top-left corner with one
  // (it can extend past the range; a single value fills every cell in the range). Anything past the grid's right or bottom edge is dropped. Non-editable cells and unreadable values are skipped and reported with onPasteError.
  // The pasted area becomes the range, with focus at its top-left. Nothing is pasted over unloaded dataSource rows (rather than silently changing only some rows)
  const pasteText = (text: string) => {
    if (!cellMode || editing || !activeCell || !text) return;
    const matrix = fromTsv(text);
    const top = cellRange ? cellRange.rowLo : activeKnownIndex;
    const left = cellRange ? cellRange.colLo : navColumns.findIndex(c => c.id === activeCell.colId);
    if (top < 0 || left < 0) return;
    const fill = cellRange && matrix.length === 1 && matrix[0].length === 1 ? cellRange : null;
    const height = fill ? fill.rowHi - fill.rowLo + 1 : matrix.length;
    const width = fill ? fill.colHi - fill.colLo + 1 : Math.max(...matrix.map(r => r.length));
    const bottom = Math.min(top + height, navRowCount) - 1;
    const right = Math.min(left + width, navColumns.length) - 1;
    const rowList: Row<TData>[] = [];
    for (let i = top; i <= bottom; i++) {
      const row = navRowAt(i);
      if (!row) return;
      rowList.push(row);
    }
    if (!rowList.length) return;
    const changes: { rowId: string; colId: string; value: unknown }[] = [];
    const skipped: GridPasteSkippedCell[] = [];
    rowList.forEach((row, ri) => {
      for (let ci = 0; ci <= right - left; ci++) {
        // Where a TSV row is shorter (rows with different numbers of values), leave the cells alone
        const cellText = fill ? matrix[0][0] : matrix[ri][ci];
        if (cellText === undefined) continue;
        const colId = navColumns[left + ci].id;
        const def = navColumns[left + ci].columnDef as KazamapColumnDef<TData>;
        const cell = { rowId: row.id, columnId: colId, text: cellText };
        if (!canEdit(def, colId, data[row.index])) {
          skipped.push({ ...cell, reason: 'readonly' });
          continue;
        }
        const res = pasteValueOf(cellText, def, handlerOf(def), m);
        if (res.error === 'unsupported') skipped.push({ ...cell, reason: 'unsupported' });
        else if (res.error) skipped.push({ ...cell, reason: 'invalid', error: res.error });
        else changes.push({ rowId: row.id, colId, value: res.value });
      }
    });
    commitEdits(changes);
    setActiveCell({ rowId: rowList[0].id, colId: navColumns[left].id });
    setRangeAnchor(bottom === top && right === left ? null : { rowId: rowList[rowList.length - 1].id, colId: navColumns[right].id });
    if (skipped.length) onPasteError?.(skipped);
  };
  // When a paste event reaches the viewport (e.g. "Paste" from the browser menu). Pastes inside editors and inputs are left alone
  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    if (!cellMode || e.target !== e.currentTarget || editing || !activeCell) return;
    e.preventDefault();
    pasteText(e.clipboardData.getData('text/plain'));
  };
  // Mod+V: browsers don't send paste events when focus is on a non-editable element (the scroll viewport).
  // During keydown, move focus to a hidden textarea, receive the paste there, and return focus to the viewport (the key's default action isn't prevented)
  const pasteSinkRef = useRef<HTMLTextAreaElement>(null);
  const restoreFromSink = () => {
    if (document.activeElement !== pasteSinkRef.current) return;
    skipFocusEntryRef.current = true;
    parentRef.current?.focus({ preventScroll: true });
    skipFocusEntryRef.current = false;
  };
  const catchPaste = () => {
    const sink = pasteSinkRef.current;
    if (!sink) return;
    sink.value = '';
    sink.focus({ preventScroll: true });
    // With nothing to paste (clipboard empty or not text), no paste event comes, so return to the viewport after a short wait
    setTimeout(restoreFromSink, 100);
  };
  const handleSinkPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    e.preventDefault();
    restoreFromSink();
    pasteText(e.clipboardData.getData('text/plain'));
  };

  // Undo / redo: write the last history entry in reverse (only cells still holding the written value go back to the value before). An entry written by undo goes to the redo history, one written by redo to the undo history.
  // Cells whose value changed after the write, unloaded rows (dataSource) and cells that aren't editable now are skipped (the entry is used up anyway).
  // Focus moves to the visible part of the restored cells (in 'cell', as a range with focus at the top-left)
  const replayHistory = (kind: 'undo' | 'redo') => {
    const entry = historyRef.current[kind].pop();
    if (!entry) return;
    const rowsById = table.getCoreRowModel().rowsById;
    const changes = entry.flatMap(({ rowId, colId, before, after }) => {
      const row = rowsById[rowId];
      const def = table.getColumn(colId)?.columnDef as KazamapColumnDef<TData> | undefined;
      if (!row || !def || !canEdit(def, colId, data[row.index]) || !isEqualValue(row.getValue(colId), after)) return [];
      return [{ rowId, colId, value: before }];
    });
    commitEdits(changes, kind);
    let top = Infinity,
      bottom = -1,
      left = Infinity,
      right = -1;
    // navIndexOf searches rows from the start, so only once per row
    const indexById = new Map<string, number>();
    for (const c of changes) {
      const r = indexById.get(c.rowId) ?? navIndexOf(c.rowId);
      indexById.set(c.rowId, r);
      const col = navColumns.findIndex(n => n.id === c.colId);
      if (r === -1 || col === -1) continue;
      top = Math.min(top, r);
      bottom = Math.max(bottom, r);
      left = Math.min(left, col);
      right = Math.max(right, col);
    }
    if (bottom === -1) return;
    moveActive(top, navColumns[left].id);
    const corner = navRowAt(bottom);
    if (cellMode) setRangeAnchor(corner && (bottom !== top || right !== left) ? { rowId: corner.id, colId: navColumns[right].id } : null);
  };

  const focusCell = (rowId: string, columnId?: string, index = navIndexOf(rowId)) => {
    const colId = columnId ?? activeCell?.colId ?? navColumns[0]?.id;
    if (index === -1 || !navColumns.some(c => c.id === colId)) return false;
    moveActive(index, colId);
    // Don't trigger "go to the first visible row" on focus (not re-rendered yet, so it looks like there is no focused cell)
    skipFocusEntryRef.current = true;
    parentRef.current?.focus({ preventScroll: true });
    skipFocusEntryRef.current = false;
    return true;
  };

  // This re-renders while locateRow waits for getRowIndex, so use the current render's values once it arrives
  const locateRef = useRef({ queryKey, scrollToVirtual, focusCell });
  locateRef.current = { queryKey, scrollToVirtual, focusCell };
  const locateAbortRef = useRef<AbortController | null>(null);
  useEffect(() => () => locateAbortRef.current?.abort(), []);
  const locateRow = async (rowId: string, options: { align?: 'start' | 'center' | 'end' | 'auto'; focus?: boolean | string } = {}) => {
    locateAbortRef.current?.abort();
    const columnId = typeof options.focus === 'string' ? options.focus : undefined;
    // When focusing, don't move if visible (only move to the position when align is given)
    const go = (index: number) => {
      const { scrollToVirtual, focusCell } = locateRef.current;
      if (!options.focus) return scrollToVirtual(index, rowId, options.align ?? 'center');
      const ok = focusCell(rowId, columnId, index);
      if (ok && options.align) scrollToVirtual(index, rowId, options.align);
      return ok;
    };
    const loaded = navIndexOf(rowId);
    if (loaded !== -1) return go(loaded);
    if (!dataSource?.getRowIndex) return false;
    const controller = new AbortController();
    locateAbortRef.current = controller;
    const index = await dataSource.getRowIndex(rowId, { ...query, signal: controller.signal });
    if (controller.signal.aborted || index < 0 || locateRef.current.queryKey !== queryKey) return false;
    // Focus on an unloaded row is applied when the row arrives (moveActive)
    return go(index);
  };

  useImperativeHandle(apiRef, () => ({
    refresh: () => {
      if (isRemote) return remote.refresh();
      // In manual mode the user refetches (with the same query)
      if (manualFiltering || manualSorting) onQueryChangeRef.current?.(query);
      return Promise.resolve();
    },
    scrollToRow: (rowId, options) => scrollToRow(rowId, options?.align),
    focusCell: (rowId, columnId) => focusCell(rowId, columnId),
    locateRow,
    scrollToIndex: (index, options) => Number.isInteger(index) && index >= 0 && index < navRowCount && scrollToVirtual(index, navRowAt(index)?.id, options?.align ?? 'center'),
    setQuery: next => {
      if (next.filters) setColumnFilters(next.filters);
      if (next.sorting) setSorting(next.sorting);
    },
    clearUndoHistory,
  }));

  const isLoading = loadingProp || remote.loading;
  // With zero columns (also when only the selection and actions columns exist) or zero rows (not while loading), show the reason below the table
  const emptyState: 'columns' | 'rows' | null = navColumns.length === 0 ? 'columns' : !isLoading && (isRemote ? remote.totalCount === 0 : rows.length === 0) ? 'rows' : null;
  const emptyMessage = emptyState === 'columns' ? m.empty.noColumns : emptyState === 'rows' ? (columnFilters.length ? m.empty.noMatch : m.empty.noRows) : '';
  // When the total row count is unknown, show only the number of matching rows
  const matchedRows = isRemote ? (remote.totalCount ?? 0) : manualFiltering ? (rowCount ?? data.length) : undefined;

  // ARIA: with keyboard navigation, the scroll viewport that holds focus is the grid (the table's role is removed and inner elements get roles).
  // Without keyboard navigation it stays a table. Row and column indexes are 1-based, rows counted from the header rows (and the filter row), since virtual scrolling leaves rows unrendered
  const cellRole = keyboardNavigation ? 'gridcell' : 'cell';
  const headerRowCount = table.getHeaderGroups().length + (enableFloatingFilter ? 1 : 0);
  const colIndexOf = useMemo(() => new Map(leafColumns.map((c, i) => [c.id, i + 1])), [leafColumns]);
  // Row ids may contain spaces etc., so build ids from row and column indexes
  const cellDomId = useCallback((rowIndex: number, colId: string) => `${gridId}-r${rowIndex}-c${colIndexOf.get(colId)}`, [gridId, colIndexOf]);
  // Settings passed to rows. A change in any of them re-renders every row, so nothing that differs per row or changes every render goes here
  const canFocusGeometry = Boolean(onGeometryFocus);
  const canHoverCell = Boolean(onCellHover);
  const rowConfig = useMemo<GridRowConfig<TData>>(
    () => ({
      api: rowApiRef,
      handlers,
      canEdit,
      isEntity,
      selectionMode: rowSelectionMode,
      selectOnRowClick,
      keyboardNavigation,
      cellRole,
      measureRow,
      headerRowCount,
      colIndexOf,
      pinnedOf,
      cellDomId,
      canFocusGeometry,
      canHoverCell,
      cellMode,
    }),
    [
      handlers,
      canEdit,
      isEntity,
      rowSelectionMode,
      selectOnRowClick,
      keyboardNavigation,
      cellRole,
      measureRow,
      headerRowCount,
      colIndexOf,
      pinnedOf,
      cellDomId,
      canFocusGeometry,
      canHoverCell,
      cellMode,
    ],
  );
  // Position of the focused cell's row (only when that row is rendered)
  const activeRowIndex =
    !activeCell || !colIndexOf.has(activeCell.colId)
      ? -1
      : virtualized
        ? (virtualItems.find(v => navRowAt(v.index)?.id === activeCell.rowId)?.index ?? -1)
        : rows.findIndex(r => r.id === activeCell.rowId);
  const gridAria = {
    'aria-label': ariaLabel,
    'aria-labelledby': ariaLabelledBy,
    // -1 while the total row count is unknown with dataSource
    'aria-rowcount': isRemote && remote.totalCount == null ? -1 : headerRowCount + navRowCount,
    'aria-colcount': leafColumns.length,
    'aria-multiselectable': keyboardNavigation && (rowSelectionMode === 'multiple' || cellMode) ? true : undefined,
    'aria-busy': isLoading || undefined,
  };

  const toolbarContext: GridToolbarContext<TData> = {
    table,
    density,
    setDensity,
    shownRows: matchedRows ?? rows.length,
    totalRows: matchedRows ?? rowCount ?? data.length,
    loading: isLoading,
    selectedRows: selectAllState ? Math.max(0, (remote.totalCount ?? 0) - selectAllState.excludedIds.length) : selectedIdsOf(rowSelection).length,
    filterCount: columnFilters.length,
    clearFilters: () => table.resetColumnFilters(true),
    saveDefaults: onSaveDefaults ? handleSaveDefaults : undefined,
    toggleColumnsPanel: enableColumnsToolPanel ? () => setIsPanelOpen(p => !p) : undefined,
    isColumnsPanelOpen: isPanelOpen,
    autoSizeAllColumns,
  };

  // The row count text (template, plural forms, function) always gets all three numbers
  const renderCountText = (ctx: GridToolbarContext<TData>) => {
    const countVars = { shown: ctx.shownRows, total: ctx.totalRows, selected: ctx.selectedRows };
    return (
      <>
        {matchedRows !== undefined ? formatMessage(m.toolbar.matchedCount, { ...countVars, n: ctx.shownRows }, lang) : formatMessage(m.toolbar.rowCount, countVars, lang)}
        {rowSelectionMode !== false && m.toolbar.separator + formatMessage(m.toolbar.selectedCount, { ...countVars, n: ctx.selectedRows }, lang)}
      </>
    );
  };

  const renderDefaultFooter = (ctx: GridToolbarContext<TData>) => (
    <div className="kz-grid-footer">
      <span className="kz-grid-toolbar-count">{renderCountText(ctx)}</span>
    </div>
  );

  const renderDefaultToolbar = (ctx: GridToolbarContext<TData>) => {
    return (
      <div className="kz-grid-toolbar">
        <div className="kz-grid-toolbar-group">
          <div className="kz-grid-density" role="group">
            {(['compact', 'comfortable'] as const).map(d => (
              <button key={d} type="button" className="kz-grid-density-button" aria-pressed={ctx.density === d} onClick={() => ctx.setDensity(d)}>
                {m.toolbar[d]}
              </button>
            ))}
          </div>

          <span className="kz-grid-toolbar-count">{renderCountText(ctx)}</span>

          {ctx.filterCount > 0 && (
            <button type="button" className="kz-grid-toolbar-link" onClick={ctx.clearFilters}>
              {formatMessage(m.toolbar.clearFilters, { n: ctx.filterCount }, lang)}
            </button>
          )}
        </div>

        <div className="kz-grid-toolbar-group">
          {ctx.saveDefaults && (
            <button type="button" className="kz-grid-toolbar-button" onClick={ctx.saveDefaults}>
              {m.toolbar.saveDefaults}
            </button>
          )}

          {ctx.toggleColumnsPanel && (
            <button type="button" className="kz-grid-toolbar-button kz-grid-toolbar-button-primary" aria-pressed={ctx.isColumnsPanelOpen} onClick={ctx.toggleColumnsPanel}>
              {m.toolbar.columnsPanel}
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <GridLocaleContext.Provider value={locale}>
      <DistinctSourceContext.Provider value={distinctSource}>
        <GridPortalStyleContext.Provider value={portalStyle}>
          <div ref={wrapperRef} className={`kz-grid-wrapper kz-grid-mode-${mode} ${className}`} style={{ ...cssVars, ...style } as React.CSSProperties}>
            {toolbar === undefined ? renderDefaultToolbar(toolbarContext) : toolbar && toolbar(toolbarContext)}

            {/* Main Grid + Sidebar */}
            <div className="kz-grid-body-container">
              <div className="kz-grid-table-area">
                {isLoading && (
                  <div className="kz-grid-loading" role="status" aria-label={m.toolbar.loading}>
                    <div className="kz-grid-loading-bar" />
                  </div>
                )}
                {/* Light veil over the rows while loading (with dataSource, skeleton rows are shown, so no veil on every scroll) */}
                {loadingProp && <div className="kz-grid-loading-veil" />}
                {/* Hidden input that receives Mod+V (selectionMode: 'cell') */}
                {cellMode && (
                  <textarea
                    ref={pasteSinkRef}
                    className="kz-grid-paste-sink"
                    aria-hidden
                    tabIndex={-1}
                    onPaste={handleSinkPaste}
                    onBlur={e => {
                      e.currentTarget.value = '';
                    }}
                    style={{ position: 'absolute', top: 0, left: 0, width: 1, height: 1, padding: 0, border: 0, opacity: 0, pointerEvents: 'none', resize: 'none' }}
                  />
                )}
                <div
                  ref={parentRef}
                  // When showing the reason, shrink the viewport to the header height and show the reason below (only rows can go inside the grid)
                  className={`kz-grid-scroll-viewport${emptyState ? ' kz-grid-scroll-viewport-empty' : ''}`}
                  onScroll={() => {
                    shrinkKeptWidth();
                    updateScrollEdges();
                  }}
                  tabIndex={keyboardNavigation ? 0 : undefined}
                  role={keyboardNavigation ? 'grid' : undefined}
                  {...(keyboardNavigation ? gridAria : undefined)}
                  aria-activedescendant={keyboardNavigation && activeCell && activeRowIndex !== -1 ? cellDomId(activeRowIndex, activeCell.colId) : undefined}
                  onKeyDown={handleKeyDown}
                  onPaste={handlePaste}
                  onMouseDownCapture={() => {
                    pointerDownRef.current = true;
                    setTimeout(() => {
                      pointerDownRef.current = false;
                    });
                  }}
                  // When entering the grid with Tab and there is no focused cell, go to the first visible row (on click, the pressed cell)
                  onFocus={e => {
                    if (!keyboardNavigation || e.target !== e.currentTarget || pointerDownRef.current || skipFocusEntryRef.current) return;
                    if ((!activeCell || navIndexOf(activeCell.rowId) === -1) && navColumns.length) moveActive(firstVisibleIndex(), navColumns[0].id);
                  }}
                  // Menu from the keyboard (menu key etc.; a mouse right click is handled by the row)
                  onContextMenu={e => {
                    if (!keyboardNavigation || e.target !== e.currentTarget || e.button === 2) return;
                    const row = activeCell ? table.getCoreRowModel().rowsById[activeCell.rowId] : undefined;
                    if (!row || !activeCell) return;
                    e.preventDefault();
                    if (Date.now() - menuKeyAtRef.current > 1000) openRowMenuAtCell(row, activeCell.colId);
                  }}
                >
                  {/* Adding width to the table would stretch the columns, so the extra space is kept as the outer box's width */}
                  <div role={keyboardNavigation ? 'presentation' : undefined} style={keptWidth > table.getTotalSize() ? { width: keptWidth } : undefined}>
                    {/* The table width is the sum of column widths (widening a column doesn't shrink the others; it scrolls horizontally) */}
                    <table
                      className="kz-grid-table"
                      style={{ width: table.getTotalSize() }}
                      role={keyboardNavigation ? 'none' : undefined}
                      {...(keyboardNavigation ? undefined : gridAria)}
                    >
                      {/* table-layout: fixed sets column widths from the first row. Specify them so the leaf column widths apply even with column group rows (colSpan) */}
                      <colgroup>
                        {leafColumns.map(c => (
                          <col key={c.id} style={{ width: c.getSize() }} />
                        ))}
                      </colgroup>
                      <thead
                        ref={theadRef}
                        className="kz-grid-thead"
                        role="rowgroup"
                        // Drops are accepted anywhere on the header (as in the Columns tool panel; the target is where the line is shown)
                        onDragOver={e => {
                          const dragged = headerDrag ? table.getColumn(headerDrag) : undefined;
                          if (!dragged) return;
                          e.preventDefault();
                          e.dataTransfer.dropEffect = 'move';
                          const th = (e.target as HTMLElement).closest<HTMLElement>('th[data-column-id]');
                          // Over empty cells in the filter row or column group rows, leave the line as is
                          if (!th) return;
                          const target = headerDropTargetOf(dragged, table.getColumn(th.dataset.columnId as string));
                          const targetTh = target && (target.id === th.dataset.columnId ? th : e.currentTarget.querySelector(`th[data-column-id="${CSS.escape(target.id)}"]`));
                          if (!target || !targetTh) {
                            if (headerDrop) setHeaderDrop(null);
                            return;
                          }
                          const rect = targetTh.getBoundingClientRect();
                          const position: DropPosition = e.clientX < rect.left + rect.width / 2 ? 'before' : 'after';
                          if (headerDrop?.id !== target.id || headerDrop.position !== position) setHeaderDrop({ id: target.id, position });
                        }}
                        onDrop={e => {
                          if (!headerDrag) return;
                          e.preventDefault();
                          if (headerDrop) moveHeader(headerDrag, headerDrop.id, headerDrop.position);
                          endHeaderDrag();
                        }}
                        onDragLeave={e => {
                          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setHeaderDrop(null);
                        }}
                      >
                        {table.getHeaderGroups().map((headerGroup, groupIndex) => {
                          // Advance by colSpan (a column group header gets the index of its first column)
                          let nextColIndex = 1;
                          return (
                            <tr key={headerGroup.id} role="row" aria-rowindex={groupIndex + 1}>
                              {headerGroup.headers.map(header => {
                                const colIndex = nextColIndex;
                                nextColIndex += header.colSpan;
                                const colDef = header.column.columnDef as KazamapColumnDef<TData>;
                                const isSorted = header.column.getIsSorted();
                                const pinned = pinnedCellProps(header.column);

                                // Empty cell in a column group's upper row, for columns not in a group
                                if (header.isPlaceholder) {
                                  return (
                                    <th
                                      key={header.id}
                                      colSpan={header.colSpan}
                                      role="columnheader"
                                      aria-colindex={colIndex}
                                      className={`kz-grid-th kz-grid-th-placeholder ${pinned.className}`}
                                      style={{ ...pinned.style, width: header.getSize() }}
                                    />
                                  );
                                }
                                const isGroup = header.subHeaders.length > 0;
                                // With onHeaderClick, pressing the header fires the event, and sorting happens only around the indicator at the right end
                                const headerClickable = !!onHeaderClick && !isGroup && !isSystemColumn(header.column.id);
                                const sortOnIconOnly = headerClickable && header.column.getCanSort();
                                // Headers truncated with … can be read in full on hover (only when header is a non-empty string)
                                const headerLabel = (
                                  <span
                                    className={`kz-grid-th-label${doneHeader === header.column.id ? ' kz-grid-th-label-done' : ''}`}
                                    title={typeof colDef.header === 'string' && colDef.header ? colDef.header : undefined}
                                  >
                                    {flexRender(header.column.columnDef.header, header.getContext())}
                                  </span>
                                );

                                return (
                                  <th
                                    key={header.id}
                                    colSpan={header.colSpan}
                                    data-column-id={header.column.id}
                                    role="columnheader"
                                    aria-colindex={colIndex}
                                    aria-sort={isSorted === 'asc' ? 'ascending' : isSorted === 'desc' ? 'descending' : header.column.getCanSort() ? 'none' : undefined}
                                    className={`kz-grid-th ${isGroup ? 'kz-grid-th-group' : ''} ${header.column.id === SELECT_COLUMN_ID ? 'kz-grid-th-select' : ''} ${header.column.getCanSort() ? 'kz-grid-th-sortable' : ''} ${pinned.className}${headerDrag === header.column.id ? ' kz-grid-th-dragging' : ''}${headerDropClassOf(header.column)}`}
                                    style={{ ...pinned.style, width: header.getSize(), ...colDef.headerStyle }}
                                    draggable={canDragHeader(header.column) || undefined}
                                    onDragStart={e => {
                                      // Pressing and moving a resize handle resizes the column (not a drag)
                                      if (resizingRef.current) {
                                        e.preventDefault();
                                        return;
                                      }
                                      e.dataTransfer.effectAllowed = 'move';
                                      // Firefox doesn't start a drag without setData
                                      e.dataTransfer.setData('text/plain', header.column.id);
                                      setHeaderDrag(header.column.id);
                                    }}
                                    onDragEnd={endHeaderDrag}
                                    onClick={e => {
                                      if (resizingRef.current) return;
                                      if (headerClickable) {
                                        // Just selecting text doesn't fire the event
                                        if (window.getSelection()?.toString()) return;
                                        const columnId = header.column.id;
                                        void Promise.resolve(onHeaderClick(columnId, e))
                                          .then(done => {
                                            if (done) setDoneHeader(columnId);
                                          })
                                          .catch(() => {});
                                        return;
                                      }
                                      header.column.getToggleSortingHandler()?.(e);
                                    }}
                                    onContextMenu={e => {
                                      e.preventDefault();
                                      if (isSystemColumn(header.column.id) || isGroup) return;
                                      setHeaderMenu({ columnId: header.column.id, x: e.clientX, y: e.clientY });
                                    }}
                                  >
                                    <div className="kz-grid-th-content">
                                      {colDef.headerSubLabel ? (
                                        <span className="kz-grid-th-labels">
                                          {headerLabel}
                                          <HeaderSubLabel text={colDef.headerSubLabel} />
                                        </span>
                                      ) : (
                                        headerLabel
                                      )}
                                      <span
                                        className={`kz-grid-th-sort${sortOnIconOnly ? ' kz-grid-th-sort-button' : ''}`}
                                        aria-hidden="true"
                                        title={sortOnIconOnly ? m.column.sortHint : undefined}
                                        onClick={
                                          sortOnIconOnly
                                            ? e => {
                                                // Not a header click (onHeaderClick)
                                                e.stopPropagation();
                                                if (resizingRef.current) return;
                                                header.column.getToggleSortingHandler()?.(e);
                                              }
                                            : undefined
                                        }
                                      >
                                        {isSorted === 'asc' ? '▲' : isSorted === 'desc' ? '▼' : header.column.getCanSort() ? '↕' : ''}
                                      </span>
                                    </div>

                                    {/* Resize Handle: Drag or Double-click for Auto-fit */}
                                    {!isGroup && header.column.getCanResize() && (
                                      <div
                                        className="kz-grid-resize-handle"
                                        // Mouse-only interaction. Keep the title from mixing into the header name
                                        aria-hidden="true"
                                        onMouseDown={startResize(header.getResizeHandler())}
                                        onTouchStart={startResize(header.getResizeHandler())}
                                        onClick={e => e.stopPropagation()}
                                        onDoubleClick={e => {
                                          e.stopPropagation();
                                          autoSizeColumn(header.column.id);
                                        }}
                                        title={m.column.autoSizeHint}
                                      />
                                    )}
                                  </th>
                                );
                              })}
                            </tr>
                          );
                        })}

                        {/* Floating filter row (only one, for the leaf row, even with column groups) */}
                        {enableFloatingFilter && (
                          <FloatingFilterRow headerGroup={table.getHeaderGroups()[table.getHeaderGroups().length - 1]} rowIndex={headerRowCount} cellRole={cellRole} />
                        )}
                      </thead>

                      <tbody role="rowgroup">
                        {virtualized ? (
                          <>
                            {/* Top spacer */}
                            {virtualItems.length > 0 && (
                              <tr aria-hidden="true">
                                <td colSpan={table.getVisibleLeafColumns().length} className="kz-grid-spacer" style={{ height: `${topSpacer}px` }} />
                              </tr>
                            )}

                            {/* Virtualized rows */}
                            {virtualItems.map(virtualRow => {
                              if (isRemote) {
                                const i = remote.indexOf(virtualRow.index);
                                if (i !== -1) return renderRow(rows[i], virtualRow.index);
                                // The block has arrived but the row is missing (totalCount and row count disagree): it won't come, so don't show a skeleton
                                if (remote.isMissing(virtualRow.index)) return null;
                                return remote.isFailed(virtualRow.index) ? renderErrorRow(virtualRow.index) : renderSkeletonRow(virtualRow.index);
                              }
                              const row = rows[virtualRow.index];
                              return row ? renderRow(row, virtualRow.index) : null;
                            })}

                            {/* Bottom spacer */}
                            {virtualItems.length > 0 && (
                              <tr aria-hidden="true">
                                <td colSpan={table.getVisibleLeafColumns().length} className="kz-grid-spacer" style={{ height: `${bottomSpacer}px` }} />
                              </tr>
                            )}
                          </>
                        ) : (
                          rows.map((row, i) => renderRow(row, undefined, i))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
                {emptyState && (
                  <div className="kz-grid-empty">
                    {emptyMessage}
                    {emptyState === 'columns' && (
                      <button type="button" onClick={() => table.toggleAllColumnsVisible(true)}>
                        {m.empty.showAllColumns}
                      </button>
                    )}
                  </div>
                )}
                {/* For screen readers. Creating it only when shown can cause the first message not to be read, so it is always present and only the text changes */}
                <div className="kz-grid-visually-hidden" role="status">
                  {emptyMessage}
                </div>
              </div>

              {/* Right Columns Tool Panel */}
              {enableColumnsToolPanel && (
                <ColumnsToolPanel
                  table={table}
                  isOpen={isPanelOpen}
                  onClose={() => setIsPanelOpen(false)}
                  onSaveDefaults={onSaveDefaults ? handleSaveDefaults : undefined}
                  setColumnOrder={setColumnOrder}
                />
              )}
            </div>

            {footer === true ? renderDefaultFooter(toolbarContext) : footer ? footer(toolbarContext) : null}

            {gridEditor}

            {rowMenu &&
              (() => {
                const row = table.getCoreRowModel().rowsById[rowMenu.rowId];
                if (!row || !rowActions) return null;
                const original = data[row.index];
                return (
                  <RowActionsMenu
                    key={rowMenu.rowId}
                    x={rowMenu.x}
                    y={rowMenu.y}
                    row={original}
                    rowId={row.id}
                    actions={rowActions.filter(a => !a.hidden?.(original))}
                    onClose={() => {
                      setRowMenu(null);
                      restoreFocus();
                    }}
                  />
                );
              })()}

            {headerMenu &&
              (() => {
                const column = table.getColumn(headerMenu.columnId);
                if (!column) return null;
                return (
                  <ColumnHeaderMenu
                    key={headerMenu.columnId}
                    x={headerMenu.x}
                    y={headerMenu.y}
                    columnId={column.id}
                    title={titleOf(column.columnDef as KazamapColumnDef<TData>, column.id)}
                    width={column.getSize()}
                    pinned={column.getCanPin() ? column.getIsPinned() : undefined}
                    onPin={side => column.pin(side)}
                    onWidthChange={w => {
                      keepRightEdge();
                      setColumnSizing(prev => ({ ...prev, [column.id]: w }));
                    }}
                    onAutoSize={() => autoSizeColumn(column.id)}
                    onAutoSizeAll={autoSizeAllColumns}
                    onResetSize={() => {
                      keepRightEdge();
                      column.resetSize();
                    }}
                    actions={headerMenuActions?.filter(a => !a.hidden?.(column.id))}
                    onClose={() => {
                      setHeaderMenu(null);
                      restoreFocus();
                    }}
                  />
                );
              })()}
          </div>
        </GridPortalStyleContext.Provider>
      </DistinctSourceContext.Provider>
    </GridLocaleContext.Provider>
  );
}
