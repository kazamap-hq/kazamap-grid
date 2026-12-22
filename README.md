# kazamap-grid

[![CI](https://github.com/kazamap-hq/kazamap-grid/actions/workflows/ci.yml/badge.svg)](https://github.com/kazamap-hq/kazamap-grid/actions/workflows/ci.yml)
[![CodeQL](https://github.com/kazamap-hq/kazamap-grid/actions/workflows/codeql.yml/badge.svg)](https://github.com/kazamap-hq/kazamap-grid/actions/workflows/codeql.yml)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)

**[Try the demo](https://kazamap-hq.github.io/kazamap-grid/)**

A React data grid for spatial data, built on [TanStack Table](https://tanstack.com/table) and
[TanStack Virtual](https://tanstack.com/virtual): floating filters, virtual scrolling over local arrays or a million
rows on a server, pending edits, a columns tool panel with saved defaults, and geometry columns that show and edit their
shapes on [MapLibre GL JS](https://maplibre.org/).

```tsx
<KazamapGrid data={rows} columns={columns} getRowId={r => r.id} />
```

> **Status:** 0.x. The API may still change before 1.0.

- **Floating filters**: a filter row under the headers, with an input for each type (a list of the values, number
  operators, date ranges, booleans, geometry types)
- **Virtual scrolling and block loading**: the same look and behaviour for a local array and for a million rows read
  from a server (`dataSource`)
- **Columns tool panel and saved defaults**: visibility, order, pinning, width, density, filters and sorting saved and
  restored as one JSON value
- **Cell editing with pending edits**: committed edits go to an `EditBuffer` instead of changing `data`; saving and
  discarding are up to the app. Undo / redo, copy and paste of cell ranges as TSV
- **Spatial data**: geometry badges and a geometry type filter, showing and drawing shapes on a map
  (`@kazamap/grid/geometry`), two-way sync of hover and selection with a MapLibre map
- **Sheet and entity modes**, row actions (buttons and a context menu), row selection, keyboard navigation (with vim
  and Emacs presets), ARIA, English and Japanese locales, dark mode

## Contents

- [Requirements](#requirements)
- [Install](#install)
- [Quick start](#quick-start)
- [Columns](#columns)
- [Filters](#filters)
- [Editing and saving](#editing-and-saving)
- [Remote data](#remote-data)
- [Selection](#selection)
- [Entity mode and row actions](#entity-mode-and-row-actions)
- [Maps](#maps)
- [Saved defaults](#saved-defaults)
- [Locales](#locales)
- [Themes and dark mode](#themes-and-dark-mode)
- [Keyboard](#keyboard)
- [The grid API (`apiRef`)](#the-grid-api-apiref)
- [Exports](#exports)
- [Things to know](#things-to-know)
- [Why](#why)
- [Development](#development)

## Requirements

| | |
| :--- | :--- |
| React | 18 / 19 (`peerDependencies`) |
| TanStack | `@tanstack/react-table` ^8.20, `@tanstack/react-virtual` ^3.11 (`dependencies`; not bundled, the app's copies are used) |
| Maps (optional) | `maplibre-gl` ^5.24 / ^6 and `@kazamap/react-maplibre-draw` ^0.1.1, only for `@kazamap/grid/geometry`. `@kazamap/react-maplibre-draw` needs React 19, so the geometry plugin does too |
| Browsers | Chrome 123, Safari 17.5, Firefox 120 or later (colours use CSS `light-dark()`) |
| Format | ESM only, with type declarations |

## Install

```bash
npm install @kazamap/grid
```

and, for the geometry plugin:

```bash
npm install maplibre-gl @kazamap/react-maplibre-draw
```

There are three entry points:

| import | What it has |
| :--- | :--- |
| `@kazamap/grid` | The grid, locales, key bindings, edit buffer helpers, types |
| `@kazamap/grid/geometry` | `geometryPlugin()` (showing and drawing shapes on a map) and `useSpatialGridSync()` (syncing with a MapLibre map). Only this entry loads maplibre-gl and `@kazamap/react-maplibre-draw` |
| `@kazamap/grid/styles.css` | The CSS (the geometry plugin's included). It is not imported from JavaScript, so import it once in the app |

## Quick start

```tsx
import { KazamapGrid, type KazamapColumnDef } from '@kazamap/grid';
import '@kazamap/grid/styles.css';

interface Shelter {
  id: string;
  name: string | null;
  category: string | null;
  capacity: number | null;
  updated_at: string | null;
}

// Keep the columns outside the component or in useMemo
const columns: KazamapColumnDef<Shelter>[] = [
  { accessorKey: 'id', header: 'ID', dataType: 'string', size: 110, pinned: 'left', floatingFilter: false },
  { accessorKey: 'name', header: 'Name', dataType: 'string', size: 220, floatingFilter: { operator: 'contains' } },
  { accessorKey: 'category', header: 'Category', dataType: 'badge' },
  { accessorKey: 'capacity', header: 'Capacity', dataType: 'number', floatingFilter: { operator: 'gte' } },
  { accessorKey: 'updated_at', header: 'Updated', dataType: 'date' },
];

export const ShelterTable = ({ rows }: { rows: Shelter[] }) => (
  // The grid fills its parent (height: 100%), so give the parent a height
  <div style={{ height: 600 }}>
    <KazamapGrid data={rows} columns={columns} getRowId={r => r.id} aria-label="Shelters" />
  </div>
);
```

- **The parent needs a height**: the grid's wrapper (`.kz-grid-wrapper`) is `height: 100%`. In a parent without a
  height, no rows show
- **Pass `getRowId`**: without it a row's id is its index in `data`, so edits and selection move to other rows when the
  data is sorted or replaced. It is required with `dataSource`
- The default locale is English (`GRID_LOCALE_EN`). For Japanese, `locale={GRID_LOCALE_JA}` or a
  `<GridLocaleProvider>` at the root of the app
- Every prop is documented in [`src/types.ts`](src/types.ts) (`KazamapGridProps`), which your editor shows as you type

## Columns

A column is TanStack Table's `ColumnDef` (`id`, `header`, `accessorKey` / `accessorFn`, `cell`, `size` / `minSize` /
`maxSize`, `enableSorting`, `enableResizing`, `filterFn`, `columns` for a column group) with more options. `dataType`
decides how a cell is drawn, filtered and edited.

A column with a `cell` is drawn by its `cell` even with a `dataType` (the filter, the editor and how auto-sizing
measures still follow the `dataType`). For example, a `list` column can keep its "contains any of the chosen values"
filter and draw chips of its own.

| `dataType` | Drawn as | Floating filter | Editor |
| :--- | :--- | :--- | :--- |
| `string` | The text | The list of values in the data (and "contains") | Text |
| `number` | The number | Number operators (`= ≥ ≤ > < ≠ range blank`; `>=9` or `1 to 9` can be typed) | Number |
| `enum` | The text | The `options`, or the list of values without them | Select |
| `badge` | One tag (`colors`) | Same as `enum` | Select |
| `list` | Tags (the value is an array of strings) | The list of values (`match: 'any' \| 'all'`) | Tag editor |
| `date` | `YYYY-MM-DD` (and `HH:mm` when there is a time; `formatDate` changes it) | A date range (to the minute with `withTime`) | Date |
| `boolean` | ✓ or empty (a checkbox when editable) | true / false / blank | true / false |
| `geometry` | A badge with the geometry type and vertex count (GeoJSON, WKT) | Geometry type | None (`geometryPlugin()` adds one) |
| None, `custom` or a type of your own | `cell` | Contains the text | Text |

Common options:

| Option | Meaning |
| :--- | :--- |
| `editable` / `nullable` / `enableNullButton` / `allowEmpty` | Whether cells can be edited (or a function of the row), clearing to NULL, whether to show the NULL button (`false` hides it; Delete still sets NULL), allowing an empty string or array |
| `options` / `colors` / `disableFree` | The choices, tag colours, refusing values that are not among the choices |
| `floatingFilter` | `false` for none, or `{ operator, distinct, debounceMs, withTime, match, loadDistinctValues, ... }` |
| `pinned` | The side the column is pinned to by default (`'left'` / `'right'`) |
| `booleanValues` / `booleanLabels` | What true and false are stored as (such as `1` / `0`), and their labels |
| `secondary` / `wrap` | A second line in the cell, wrapping (both only with `mode="entity"`) |
| `headerSubLabel` | A small label under the header (a database column name, a unit). Clicking it copies it |
| `renderNull` | `true` to draw `null` / `undefined` cells too (passed to `cell` if there is one; by default the grid shows `NULL`) |
| `cellStyle` / `headerStyle` / `hideInToolPanel` | Styles for the column, leaving it out of the columns tool panel |

To style whole rows (rows pending deletion, rows in conflict), add a class name with the `getRowClassName(row, rowId)`
prop.

- A `null` / `undefined` cell shows a faint `NULL` (it does not reach `cell` unless the column has `renderNull: true`).
  An empty string or array shows nothing, so the two can be told apart
- Whether a column is shown at first is not set on the column: use `initialColumnState.visibility`

## Filters

- Text, number and date inputs apply after 250 ms (`debounceMs`), or at once on Enter. Selections apply at once
- A string column lists the values in the data by default. For a column of almost unique values, such as names, use
  `floatingFilter: { operator: 'contains' }` for a text input
- The list of values is built from the rows that pass the other columns' filters, with a count for each (up to 500;
  search for more)

With server-side filtering (`onQueryChange`, `dataSource.getRows`), `filters` is TanStack's `ColumnFiltersState`
(`{ id, value }[]`). The shape of `value` depends on the column, and every shape is plain JSON:

| Column | `value` |
| :--- | :--- |
| A list of values (string, list, enum / badge without `options`, `distinct: true`) | `unknown[]` (`null` is blank). Free text in a string column is `{ contains: string }`. A column whose list is loaded with values unchecked from "all" sends `{ exclude: unknown[] }` (everything but these) |
| enum / badge with `options` | `string` (blank is `BLANK_OPTION`) |
| number | `{ op: 'eq' \| 'gte' \| 'lte' \| 'gt' \| 'lt' \| 'ne' \| 'range' \| 'blank', value?, min?, max? }` |
| date | `{ from?, to?, blank? }` (`YYYY-MM-DD`, or `YYYY-MM-DDTHH:mm` with `withTime`). Both ends are included; days follow the locale's time zone |
| boolean | `true \| false \| BLANK_OPTION` |
| geometry | `'Point' \| 'LineString' \| 'Polygon' \| BLANK_OPTION` |
| A text input | `string` |

The types (`NumberFilterValue`, `DateFilterValue`, `BooleanFilterValue`, `ContainsFilterValue`,
`ExcludeFilterValue`) and `BLANK_OPTION` are exported from `@kazamap/grid`.

## Editing and saving

In an `editable: true` column, a double click, Enter or F2 opens the editor (Enter commits, Escape cancels). A committed
edit does not change `data`: it goes into the **pending edits** (`EditBuffer`). Edited cells are tinted green, and
filtering, sorting and display use the edited values.

```tsx
import { KazamapGrid, EMPTY_EDITS, applyEdits, pendingCount, type EditBuffer } from '@kazamap/grid';

const [edits, setEdits] = useState<EditBuffer>(EMPTY_EDITS);

<KazamapGrid data={rows} columns={columns} getRowId={r => r.id} edits={edits} onEditsChange={setEdits} />

<button disabled={!pendingCount(edits)} onClick={() => setEdits(EMPTY_EDITS)}>Discard</button>
<button
  disabled={!pendingCount(edits)}
  onClick={async () => {
    await save(edits); // row id → column id → { value, original }
    setRows(applyEdits(rows, edits, r => r.id, columnId => columnId)); // the 4th argument maps a column id to its accessorKey
    setEdits(EMPTY_EDITS);
  }}
>
  Save ({pendingCount(edits)})
</button>
```

- Only columns with an `accessorKey` can be edited (nested paths such as `"a.b"` too; an array index, `"items.0.name"`,
  replaces within the array). Columns with an `accessorFn` cannot
- Setting a cell back to its value before the first edit removes that edit
- To save cell by cell, use `onCellValueChange({ rowId, columnId, oldValue, newValue, row })`
- Without `edits` / `onEditsChange` the grid keeps the edits itself
- Mod+Z undoes the last write (one commit, a Delete over a range, a paste: whatever was written at once) and
  Mod+Shift+Z / Mod+Y redoes it, whatever the `selectionMode`, up to 100 steps. Undoing is reported like a commit,
  through `onEditsChange` and `onCellValueChange` (per cell). A cell whose value changed after the write is not undone.
  The history is cleared when `edits` is emptied from outside (after saving or discarding) and when `dataSource` is
  replaced; clear it at other times with `apiRef.current.clearUndoHistory()`, or turn undo off with
  `keyBindings={{ undo: false, redo: false }}`

**Conflicts**: when `data` is fetched again while there are edits (someone else saved) and a value changed under an
edit, `conflictsOf` finds those cells. The grid shows nothing by itself: mark the rows with `getRowClassName`.

```tsx
import { conflictsOf } from '@kazamap/grid';

// row id → column id → { original, current }. The arguments are the same as applyEdits'
const conflicts = useMemo(() => conflictsOf(rows, edits, r => r.id, columnId => columnId), [rows, edits]);
const getRowClassName = useCallback((_row: Row, rowId: string) => (rowId in conflicts ? 'my-row-conflict' : undefined), [conflicts]);

<KazamapGrid data={rows} edits={edits} onEditsChange={setEdits} getRowClassName={getRowClassName} ... />
```

```css
.kz-grid-row.my-row-conflict { --kz-grid-row-tint: rgba(245, 158, 11, 0.2); }
```

- A cell is in conflict when its value in `data` is neither its `original` (the value before the first edit) nor the
  edited value. Right after saving and fetching again (the value equals the edited value) it is not
- Rows not in `data` (deleted, or not loaded by a `dataSource`) are left out. With a `dataSource`, keep the rows
  received from `getRows` and pass those

## Remote data

Either way, the grid does not filter or sort the rows itself: it hands the query (`GridQuery = { filters, sorting }`)
to the app.

**1. `manualFiltering` / `manualSorting`**: the app owns `data` (one page, fetched with TanStack Query or anything else).

```tsx
<KazamapGrid
  data={pageRows}
  rowCount={matchedCount}
  loading={isFetching}
  manualFiltering
  manualSorting
  onQueryChange={setQuery} // the query after debouncing; also called once after the first render
  loadDistinctValues={loadDistinctValues}
  columns={columns}
  getRowId={r => r.id}
/>
```

**2. `dataSource`**: only the blocks in view are read, with skeleton rows until they arrive. Use this for many rows.

```tsx
const dataSource = useMemo<GridDataSource<Row>>(
  () => ({
    // endRow is exclusive. signal aborts when the query changes or the block is scrolled past
    getRows: ({ startRow, endRow, filters, sorting, signal }) =>
      api.fetchRows({ offset: startRow, limit: endRow - startRow, filters, sorting }, { signal }), // → { rows, totalCount }
    // Optional: a row's position under the current query, so that apiRef.locateRow can reach rows not loaded yet
    getRowIndex: (rowId, { filters, sorting, signal }) => api.fetchRowIndex(rowId, { filters, sorting }, { signal }),
    blockSize: 100,
  }),
  [],
);

<KazamapGrid dataSource={dataSource} getRowId={r => r.id} columns={columns} loadDistinctValues={loadDistinctValues} onError={(error, params) => report(error)} />
```

- Do not create the `dataSource` on every render (a new one reads everything again)
- After saving, `await apiRef.current?.refresh()` before clearing the edit buffer (the scroll position stays and only
  the blocks in view are read again)
- Rows of a block whose `getRows` failed show "Failed to load" with a retry button. `onError` reports the failure
  (aborts are not reported)
- **Load the lists of values from the server with `loadDistinctValues`**: in both ways only some of the rows are at
  hand. Without it, the lists show only the values at hand, and say so

```ts
const loadDistinctValues: LoadDistinctValues = ({ columnId, search, filters, signal }) =>
  api.fetchDistinct({ columnId, search, filters }, { signal }); // → { value, count? }[] (value: null is blank)
```

## Selection

```tsx
<KazamapGrid rowSelection="multiple" selectedRowIds={ids} onSelectionChange={(rows, ids) => setIds(ids)} ... />
```

- `'multiple'`: a checkbox column first. Shift + click, or dragging from a checkbox over other rows, selects a range;
  the header checkbox selects every filtered row. Add `selectOnRowClick` to select by clicking a row too
- `'single'`: a click selects the row (Cmd / Ctrl + click deselects it)
- Without `selectedRowIds` the grid keeps the selection itself
- With a `dataSource`, the header checkbox selects every row matching the query. Rows not loaded cannot be held by id,
  so this is kept apart in `selectAll: { excludedIds } | null` / `onSelectAllChange(state, query)`: do bulk
  operations on the server with the query and `excludedIds`

### Cell ranges

```tsx
<KazamapGrid selectionMode="cell" onCellRangeChange={range => setRange(range)} ... />
```

- With `selectionMode: 'cell'`, dragging over cells, Shift + click and Shift + arrow keys select a range of cells, and
  Mod+C copies it as TSV (pastes straight into Excel or a spreadsheet)
- Mod+V pastes TSV from the clipboard (copied from Excel or a spreadsheet too): from the focused cell without a range,
  or from the range's top left corner, at the clipboard's size (beyond the range if larger; a single value fills the
  whole range). What falls past the edge of the table is dropped. Values are read by the same rules as the editor's
  commit; cells that cannot be edited and values that cannot be read (text in a number column) are skipped and reported
  with `onPasteError(skipped)`. The pasted cells become the range. With an editor open, paste goes to the editor
- With `'cell'`, clicking a cell does not select the row: rows are selected with the `rowSelection` checkbox and Space.
  A double click still edits
- While dragging, moving the pointer near or past the edge scrolls and extends the range (in all four directions; the
  edges are below the header and inside the pinned columns). Dragging over row checkboxes scrolls up and down the same
  way. With a `dataSource` the range can extend over rows not loaded, and stays while the query is the same even when
  its first row is no longer loaded (copy and Delete wait until the range's rows are loaded)
- The default is `'row'` (dragging over cells selects text)
- `onCellHover({ rowId, columnId, row } | null)` reports the hovered cell, whatever the `selectionMode`

## Entity mode and row actions

`mode="entity"` is for admin lists (users, layers): rows grow to fit their content, vertical rules go away, and cells
can have a second line (`secondary`) and wrap (`wrap`). Data, filters, selection and saved defaults work as in sheet
mode.

```tsx
<KazamapGrid
  mode="entity"
  data={users}
  getRowId={u => u.id}
  columns={[
    { accessorKey: 'name', header: 'User', dataType: 'string', secondary: u => u.email },
    { accessorKey: 'role', header: 'Role', dataType: 'badge' },
    { accessorKey: 'note', header: 'Notes', wrap: true },
  ]}
  rowActions={[
    { id: 'edit', label: 'Edit', icon: '✏️', onClick: u => openEditor(u) },
    { id: 'copy', label: 'Copy email address', menuOnly: true, onClick: u => copy(u.email) },
    { id: 'delete', label: 'Delete', icon: '🗑', danger: true, shortcut: 'Mod+Delete', disabled: u => u.role === 'admin', onClick: (u, id) => remove(id) },
  ]}
/>
```

`rowActions` work in both modes: buttons in a column pinned to the right, and the row's context menu (`menuOnly` for
the menu only). There is no confirmation dialog: show one in `onClick` if needed.

`headerMenuActions` adds items to a column header's context menu (pinning, width), above the grid's own:
`{ id, label, icon, onClick: columnId => …, hidden, disabled, danger }`.

`onHeaderClick` (`(columnId, event) => boolean | void | Promise<…>`) replaces what a click on a header does. With it, a
click does not sort (only the area around the sort mark does), so it can copy the column name, for example. Returning
true flashes the name's colour briefly. Without it, a click anywhere on the header sorts.

## Maps

```tsx
import { geometryPlugin, useSpatialGridSync } from '@kazamap/grid/geometry';
import 'maplibre-gl/dist/maplibre-gl.css';
import '@kazamap/react-maplibre-draw/style.css';

// Do not create the plugin on every render (the editor would be recreated)
const plugins = [geometryPlugin({ mapStyle: 'https://example.com/style.json' })];

const { gridProps } = useSpatialGridSync<Shelter>({
  map,                  // the maplibre Map (null until it exists)
  sourceId: 'shelters', // the source to set feature-state on (with sourceLayer for vector tiles)
  featureIdKey: 'id',   // the property that is both the row id and the feature id
});

<KazamapGrid {...gridProps} data={rows} columns={columns} plugins={plugins} rowSelection="multiple" />
```

- **`geometryPlugin()`**: a click on a geometry cell (a GeoJSON Geometry) shows it on a map in a popup; a double click
  opens a full map to draw and edit it. Options: `mapStyle`, `editorScope`, `otherShapes`, `otherShapesLimit` (how many
  other rows' shapes to show behind it; default 5000), `initialView`, `color`, `tools`, `locale`, `drawTheme`,
  `onEditCancel`, `parseGeometry`, `formatGeometry` (converting WKT or other formats to and from GeoJSON)
  - Escape closes the editor (except inside the map, where Escape belongs to drawing). With `editorScope: 'viewport'`
    it is a modal and Tab stays inside
- **`useSpatialGridSync()`**: writes row hover and selection to the map's feature-state (`hover`, `selected`), and
  turns hover and clicks on the map into highlight, selection and scrolling in the grid. A geometry cell's "zoom to"
  fits the map to its bounding box
  - Make the feature ids the row ids (`promoteId: featureIdKey` for a GeoJSON source), and have the style's paint read
    `['feature-state', 'hover']` and `['feature-state', 'selected']`
  - Do not override `getRowId` from `gridProps`
- Without the plugin, a geometry column still has its badges and geometry type filter (a WKT string only has its type
  read; pass `parseGeometry` to show it on a map)
- A screen without a map can handle `onGeometryFocus` itself

### WKT / EWKT columns

For WKT or EWKT strings (from PostGIS, for example), convert to and from GeoJSON with `parseGeometry` and
`formatGeometry`. The library has no converter of its own; this example uses `wellknown`:

```tsx
import { geometryPlugin } from '@kazamap/grid/geometry';
import { parse, stringify } from 'wellknown';
import type { Geometry } from 'geojson';

const plugins = [
  geometryPlugin({
    // Cell value → GeoJSON, without the SRID=4326; prefix. A value that cannot be read is null (replaced when edited)
    parseGeometry: v => (typeof v === 'string' ? (parse(v.replace(/^SRID=\d+;/i, '')) as Geometry | null) : null),
    // Committed GeoJSON → cell value, keeping the SRID of the value before the edit (original)
    formatGeometry: (g, original) => {
      if (!g) return null;
      const srid = typeof original === 'string' ? original.match(/^SRID=\d+;/i)?.[0] ?? '' : '';
      return srid + stringify(g as any);
    },
  }),
];
```

- `parseGeometry` is called for the preview, when editing starts, and for the other rows' shapes behind the editor
  (`otherShapes: 'all'` is every row, up to `otherShapesLimit`). Cache the results by value if it is slow
- Whether a shape changed is decided by comparing the converted GeoJSON (a difference in formatting alone is not a
  change)
- The drawing tool rounds coordinates to 7 decimal places: after one edit is applied, every vertex of the shape has 7
  places, moved or not
- Keeping the SRID as above is only right when the shape is drawn in the same coordinate system as the original value
  (longitude / latitude, like the map). A NULL value or one without an SRID gets none
- Pass the same function to `useSpatialGridSync({ parseGeometry })` so that "zoom to" works for WKT cells too

## Saved defaults

"📌 Save as default" on the toolbar hands the visibility, order, pinning, width, density, filters and sorting of the
columns to the app as a `ColumnState` (ready for `JSON.stringify`). Where it is stored is up to the app.

```tsx
<KazamapGrid
  initialColumnState={saved}                       // Partial<ColumnState>
  onSaveDefaults={state => saveUserPreference('shelters', state)}
  ...
/>
```

- **`initialColumnState` is read on the first render only.** When it is loaded asynchronously, render the grid once it
  is loaded, or change the grid's `key`
- Ids of columns no longer in the column definitions are dropped when restoring
- Without `onSaveDefaults` there is no button

## Locales

English and Japanese are included (`GRID_LOCALE_EN` / `GRID_LOCALE_JA`). A locale has the messages, the language
(collation, number formatting) and the time zone (how dates show, and where a day starts for the date filter).

```tsx
import { GRID_LOCALE_EN, GridLocaleProvider, createGridLocale } from '@kazamap/grid';

// Add a time zone to an included locale, or change some of its messages
const locale = createGridLocale({ timeZone: 'America/Los_Angeles', messages: { /* only the messages to change */ } }, GRID_LOCALE_EN);

// Once at the root of the app (a <KazamapGrid locale> takes precedence)
<GridLocaleProvider locale={locale}><App /></GridLocaleProvider>
```

For another language, write a `GridLocale` of your own (every message is plain data or a function for plurals); see
`GRID_MESSAGES_EN` in [`src/core/locales.ts`](src/core/locales.ts).

## Themes and dark mode

- **Dark mode**: follows the OS by default. An app that switches itself puts `.dark` / `.light` on any ancestor; an
  app with other class names sets `--kz-grid-color-scheme: dark` / `light`
- **CSS variables**: `--kz-grid-bg`, `--kz-grid-header-bg`, `--kz-grid-text`, `--kz-grid-border`, `--kz-grid-accent`,
  `--kz-grid-cell-padding-x` and more (see [`src/styles/grid.css`](src/styles/grid.css)). Overrides can give both
  sides with `light-dark(light, dark)`
- **The `theme` prop**: the same tokens with TypeScript completion (`accentColor`, `fontSize`, `cellPaddingX`, …)
- **Row heights** are not set in CSS, because virtual scrolling needs them in JavaScript: use `rowHeight` or
  `theme.rowHeightCompact` / `rowHeightComfortable` (default 32 / 44 px)
- **Toolbar**: `toolbar={false}` for none; a function replaces the default (density, saving, the columns panel,
  auto-sizing every column, clearing filters and the row count come in its `GridToolbarContext`)
- **Footer**: none by default. `footer={true}` shows the row count (filtered / total, selected); a function replaces it
  (with the same `GridToolbarContext` as `toolbar`)

## Keyboard

Clicking a cell or tabbing into the grid focuses a cell.

| Key | Action |
| :--- | :--- |
| ↑ ↓ ← →, Home / End, PageUp / PageDown, Mod+arrow | Move |
| Shift + a move key | Extend the cell range (`selectionMode: 'cell'`) |
| Tab / Shift+Tab | Next / previous cell (out of the grid at the ends) |
| Enter, F2 | Start editing |
| Delete, Backspace | Clear the cell (editable cells only; the whole range with `selectionMode: 'cell'`) |
| Escape | Clear the cell range (`selectionMode: 'cell'`) |
| Space / Shift+Space | Select or deselect the row / a range of rows (in an editable boolean cell, Space toggles the value) |
| Menu key, Shift+F10, Ctrl+Enter | The row actions menu |
| Mod+C | Copy the cell's text (the range as TSV with `selectionMode: 'cell'`) |
| Mod+V | Paste TSV (`selectionMode: 'cell'`; received through the browser's paste event in a hidden input, so `keyBindings` cannot change it) |
| Mod+Z / Mod+Shift+Z, Mod+Y | Undo / redo the last write (with an editor open, its own undo) |

Mod is ⌘ on a Mac and Ctrl elsewhere. Change the bindings with `keyBindings`.

Escape reaches `onCellKeyDown` too (before the grid). If `onCellKeyDown` clears the row selection on Escape, one Escape
clears both the row selection and the range; to clear only the range, do nothing in `onCellKeyDown` while there is a
range (`onCellRangeChange` tells). `preventDefault` in `onCellKeyDown` keeps the grid from clearing the range.

```tsx
import { VIM_KEY_BINDINGS, mergeKeyBindings } from '@kazamap/grid';

<KazamapGrid keyBindings={{ edit: ['Enter', 'F2', 'e'], nextCell: false }} />              // over the defaults; false turns a binding off
<KazamapGrid keyBindings={mergeKeyBindings(VIM_KEY_BINDINGS, { copyCell: ['y y'] })} />    // a preset, and a key sequence
```

`VIM_KEY_BINDINGS` and `EMACS_KEY_BINDINGS` are included. Keys for row actions go in `GridRowAction.shortcut`, anything
else in `onCellKeyDown`. `keyboardNavigation={false}` turns it all off.

## The grid API (`apiRef`)

```tsx
const gridApi = useRef<GridApi>(null);
<KazamapGrid apiRef={gridApi} ... />
```

| Method | What it does |
| :--- | :--- |
| `refresh(): Promise<void>` | Reads again with the same query. With a `dataSource`, resolves when the blocks in view have arrived; with `manualFiltering`, calls `onQueryChange` again |
| `scrollToRow(rowId, { align? }): boolean` | Scrolls to the row. `false` for a row filtered out or not loaded |
| `focusCell(rowId, columnId?): boolean` | Focuses the cell |
| `locateRow(rowId, { align?, focus? }): Promise<boolean>` | `scrollToRow` that also reaches rows a `dataSource` has not loaded (needs `dataSource.getRowIndex`) |
| `scrollToIndex(index, { align? }): boolean` | Scrolls to a position in the current order (from 0) rather than a row id; the row need not be loaded |
| `setQuery({ filters?, sorting? }): void` | Sets the filters and sorting from outside (the side left out stays) |
| `clearUndoHistory(): void` | Clears the undo / redo history (done by itself when `edits` is emptied from outside or `dataSource` is replaced) |

## Exports

**`@kazamap/grid`**

| Kind | Names |
| :--- | :--- |
| Components | `KazamapGrid`, and as parts `FloatingFilterRow`, `ColumnsToolPanel`, `SpatialBadge`, `CellEditor`, `TagEditor` |
| Locales | `GRID_LOCALE_EN`, `GRID_LOCALE_JA`, `GRID_MESSAGES_EN`, `GRID_MESSAGES_JA`, `createGridLocale`, `mergeGridMessages`, `GridLocaleProvider`, `GridLocaleContext`, `useGridLocale`, `formatMessage`, `formatNumber` |
| Keys | `DEFAULT_KEY_BINDINGS`, `VIM_KEY_BINDINGS`, `EMACS_KEY_BINDINGS`, `KEY_SEQUENCE_TIMEOUT`, `mergeKeyBindings`, `formatKey`, `matchesKey` |
| Edit buffer | `EMPTY_EDITS`, `applyEdits`, `conflictsOf`, `pendingCount`, `setCell` |
| Filters | `BLANK_OPTION`, the types `NumberFilterValue`, `NumberFilterOp`, `DateFilterValue`, `BooleanFilterValue`, `ContainsFilterValue`, `ExcludeFilterValue` |
| Types | `KazamapGridProps`, `KazamapColumnDef`, `FloatingFilterConfig`, `ColumnState`, `GridApi`, `GridQuery`, `GridDataSource`, `GetRowsParams`, `GetRowsResult`, `GridSelectAllState`, `LoadDistinctValues`, `DistinctValue`, `EditBuffer`, `EditConflicts`, `CellValueChangeParams`, `GridRowAction`, `GridHeaderMenuAction`, `GridTheme`, `GridToolbarContext`, `KazamapGridPlugin`, `CellRenderContext`, `CellEditorProps`, `GeometryFocusEvent`, `GridLocale`, `GridKeyBindings` and more ([`src/index.ts`](src/index.ts)) |

**`@kazamap/grid/geometry`**: `geometryPlugin`, `useSpatialGridSync`, `DEFAULT_MAP_STYLE`, `isGeoJsonGeometry`, and the
types `GeometryPluginOptions`, `GeometryEditCancelEvent`, `OtherShapes`, `MapView`, `SpatialGridSyncOptions`,
`SpatialGridSyncResult`, `SpatialGridProps`

How each `dataType` is drawn, edited and filtered can be replaced with a plugin (`KazamapGridPlugin`), which can also
add types of your own.

## Things to know

- **`@tanstack/react-table` is v8**: the column type (`KazamapColumnDef`) and the filter and sorting types
  (`ColumnFiltersState`, `SortingState`) are v8's. If the app uses another major version, `node_modules` has both and
  the app's TanStack types do not mix with the grid's: import the types from `@kazamap/grid`
- **One React, one maplibre-gl**: a package linked from a folder (`file:`, `npm link`) can pick up a second React from
  its own `node_modules` ("Invalid hook call"). With Vite, set `resolve.dedupe: ['react', 'react-dom', 'maplibre-gl']`
- **maplibre-gl 6 and Vite**: maplibre-gl 6 loads its worker from a file next to it, which Vite copies neither for the
  dev server nor into a build ("Worker failed to load"). Give it the address once, before the first map (maplibre-gl
  6.13 or later; maplibre-gl 5 needs none of this):

  ```ts
  import { setWorkerUrl } from 'maplibre-gl';
  import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';

  setWorkerUrl(workerUrl);
  ```

- **Import the CSS**: `@kazamap/grid/styles.css` once; with the geometry plugin also
  `maplibre-gl/dist/maplibre-gl.css` and `@kazamap/react-maplibre-draw/style.css`
- **Give the parent a height** (see [Quick start](#quick-start))
- **Do not recreate** `columns`, `dataSource` or plugins (what `geometryPlugin()` returns): keep them outside the
  component or in `useMemo`. New `columns` or plugins rebuild the columns and filter again; a new `dataSource` reads
  again. When they are recreated on 5 renders in a row, the grid warns once in the console in development
  (`process.env.NODE_ENV` other than `production`)
- **Fine to pass inline**: the `plugins` array (`plugins={[myPlugin]}`; the same elements count as the same),
  `locale` (`{ ...GRID_LOCALE_JA, timeZone }`, `createGridLocale(...)`; the same `lang`, `timeZone` and messages count
  as the same, but functions or plural messages written inline are new each time), `rowActions`,
  `headerMenuActions`, `onHeaderClick`, `getRowId`, `keyBindings`, `getRowClassName`, and callbacks such as
  `onRowClick`, `onRowHover` and `onGeometryFocus`
- **A row is drawn again only when something about it changes** (on hover or focus moves, the previous and the next
  row; on scroll, only the rows coming into view). That is: its data, selection, hover, focus or edits, the result of
  `getRowClassName`, or the result of `hidden` / `disabled` / `label` of `rowActions`; and every row when `columns`,
  plugins, the locale, column visibility / order / pinning or the width of a pinned column change. If a column's
  `cell`, `secondary` or `editable`, or a plugin's `renderCell`, reads **anything other than the row and the column
  definition** (component state, say) through a closure, a change of that value does not redraw the rows: put it in
  the dependencies of the `useMemo` that makes `columns` (or the plugin), and every row is drawn again. The same goes
  for changing only the `icon` of a row action under the same `label`
- **`initialColumnState` is read on the first render only** (see [Saved defaults](#saved-defaults))
- **Copying a cell (Mod+C)** uses `navigator.clipboard`, so it works only on https or localhost pages
- Reordering columns by dragging a header uses native HTML5 drag and drop, which does not work on touch screens (use
  ▲▼ in the columns tool panel)
- Screen reader output has been checked only through Chrome's accessibility tree so far

## Why

Commercial data grids put the features most needed in practice behind paid licences, and their DOM and imperative
APIs fit React's idioms and modern state management poorly. Simpler tables lack what spatial data needs: geometry
columns, a map that follows the grid, flexible inline filters and detailed column management. kazamap-grid takes
TanStack Table's model and TanStack Virtual's scrolling as its core and builds on them:

- **The features used every day, done well**: floating filters, lazy loading with virtual scrolling, and a columns
  tool panel. Not pivot tables
- **Two modes**: **entity** (`mode="entity"`) for admin lists, with two-line cells, status badges and row actions;
  **sheet** (`mode="sheet"`, the default) for tables of spatial data and query results, dense, virtualised, with
  geometry badges, map popups and pinned columns
- **Spatial-native**: geometry columns with type badges and a type filter, drawing and editing on a map
  (`geometryPlugin()`), and two-way sync with a MapLibre map (hover highlights a feature, a click on the map selects
  and scrolls to the row, a cell zooms the map to its bounding box)
- **Saved defaults**: column widths, visibility, order, pinning, density, filters and sorting saved with one click

## Development

```bash
npm install
npm run dev           # the demo (src/demo) on a dev server
npm test              # vitest: pure logic without a DOM, the hooks and the grid in jsdom (virtual scrolling off)
npm run typecheck     # type-check the package, the tests and the demo
npm run build         # type-check, then the library (dist/) and its type declarations
npm run build:demo    # the static demo (dist-demo/), as deployed to GitHub Pages
npm run format        # prettier
npm run perf          # rendering timings in headless Chrome (see the top of scripts/perf.mjs)
```

- The drawing library (`@kazamap/react-maplibre-draw`, built on `@kazamap/draw`) comes from npm. To try local changes
  to it, link it with `npm link` (`resolve.dedupe` in `vite.config.ts` keeps React and maplibre-gl single)
- The demo ([`src/demo/App.tsx`](src/demo/App.tsx)) switches between local data, `manualFiltering`, a million rows
  through a `dataSource`, the map, entity mode, themes and a custom toolbar. It doubles as an example of use
- `npm run perf` opens the demo in headless Chrome, causes a scroll, ↓, a hover, an edit commit or a column resize once
  per frame, and reports how long each takes to render ([`scripts/perf.mjs`](scripts/perf.mjs),
  [`src/demo/perf.ts`](src/demo/perf.ts); `--cpu 4` runs the CPU at a quarter of its speed). The demo at
  `?perf&rows=10000&cols=30` is a grid of any size

```
src/
  index.ts            the public entry (@kazamap/grid)
  types.ts            props, column definitions, plugins and other types
  core/               the grid (KazamapGrid.tsx) and the logic that needs no DOM
  components/         filters, editors, the columns tool panel and other parts
  plugins/geometry/   @kazamap/grid/geometry (maps, drawing, syncing with MapLibre)
  styles/             the CSS (built into dist/styles.css)
  demo/               the demo app
```

### Checks on GitHub

- **CI** ([`ci.yml`](.github/workflows/ci.yml)): format, types, the library build, the tests and the demo build on each
  push to `main` and each pull request
- **Pages** ([`pages.yml`](.github/workflows/pages.yml)): deploys the demo when a release is published, built from the
  release's tag, so the demo is the version on npm
- **Release** ([`release.yml`](.github/workflows/release.yml)): on a version tag, runs CI on it and stages the version
  on npm
- **CodeQL** ([`codeql.yml`](.github/workflows/codeql.yml)): GitHub's static security analysis of the code and the
  workflows
- **Security review** ([`security-review.yml`](.github/workflows/security-review.yml)): an AI review for security only,
  by Claude on Amazon Bedrock, on the changed code **with its comments removed**, so text written in a pull request
  cannot steer it ([`scripts/security-review.ts`](scripts/security-review.ts)). Needs the `AWS_BEARER_TOKEN_BEDROCK`
  secret (a Bedrock API key); pull requests from forks are skipped
- Copilot's code review reads [`.github/copilot-instructions.md`](.github/copilot-instructions.md)

### Releasing

Releases go through npm's [staged publishing](https://docs.npmjs.com/staged-publishing): GitHub Actions stages the
version with trusted publishing (no npm token anywhere), and it is public only once a maintainer approves it.
[`scripts/release.sh`](scripts/release.sh) drives it from an up-to-date `main`:

```bash
scripts/release.sh prepare minor  # patch (the default), minor or major: opens the pull request "Release vX.Y.Z"
scripts/release.sh publish        # once that is merged: pushes the tag vX.Y.Z
# the Release workflow runs CI on the tag and stages the version: approve it on npmjs.com (2FA), then
scripts/release.sh publish        # again: creates the GitHub release
```

`publish` stops unless CI passed on main's commit, and skips what is already done, so the same command goes on from
where it stopped.

## License

[Apache-2.0](LICENSE)
