import type { ColumnDef } from '@tanstack/react-table';
import type { KazamapColumnDef, KazamapGridPlugin, MeasureText } from '../types';
import { SpatialBadge } from '../components/SpatialBadge';
import { Chip } from '../components/Chip';
import { TagEditor } from '../components/TagEditor';
import { countVertices, geometryText, geometryTypeFilter, geometryTypeOf } from './spatial';
import { withChoiceFilters } from './distinct';
import { numberFilter } from './number_filter';
import { dateFilterOf, formatDateValue } from './date';
import { booleanFilter, booleanFilterOf, readBoolean } from './boolean';
import { BooleanCell } from '../components/BooleanCell';
import { defaultText } from './auto_size';
import type { GridLocale } from './locales';

// Widths of chips (.kz-grid-chip) and badges (.kz-spatial-badge) for column auto-size. Keep in sync with the CSS fonts and padding
const CHIP_FONT = { fontSize: '10px', fontWeight: 700 };
/** 8px padding + 1px border on each side */
const CHIP_SPACE = 18;
const CHIP_GAP = 4;
const chipWidth = (value: unknown, measure: MeasureText) => measure(String(value), CHIP_FONT) + CHIP_SPACE;
const BADGE_FONT = { fontSize: '11px', fontFamily: 'monospace' };

const geometryBadgeWidth = (value: unknown, measure: MeasureText) => {
  const t = geometryTypeOf(value);
  if (!t) return measure('-');
  const n = countVertices(value);
  // 6px padding + 1px border on each side, the icon, and a 4px gap
  return 14 + measure('📍') + 4 + measure(t, BADGE_FONT) + (n === undefined ? 0 : 4 + measure(`(${n}v)`, { ...BADGE_FONT, fontSize: '9px' }));
};

/**
 * Core defaults: the geometry badge and geometry type filter (map display and editing are layered on by
 * geometryPlugin()), the number filter, date display and range filter, the boolean checkbox, and badge / list tags.
 * Dates are displayed and filtered in the locale's time zone
 */
const corePlugins = (locale: GridLocale): KazamapGridPlugin[] => [
  {
    name: 'core-geometry',
    dataTypes: ['geometry'],
    renderCell: ({ value }) => <SpatialBadge value={value} />,
    toText: geometryText,
    // The value itself (GeoJSON as JSON, WKT as is), not the displayed summary (Polygon (12v))
    toCopyText: defaultText,
    measureWidth: (value, _column, measure) => geometryBadgeWidth(value, measure),
    filterFn: geometryTypeFilter,
  },
  {
    name: 'core-number',
    dataTypes: ['number'],
    filterFn: numberFilter,
  },
  {
    name: 'core-date',
    dataTypes: ['date'],
    renderCell: ({ value, column }) => formatDateValue(value, locale, column.formatDate),
    toText: (value, column) => formatDateValue(value, locale, column.formatDate),
    filterFn: dateFilterOf(locale.timeZone),
  },
  {
    name: 'core-boolean',
    dataTypes: ['boolean'],
    renderCell: ctx => <BooleanCell {...ctx} />,
    renderNull: true,
    toText: (value, column) => {
      const b = readBoolean(value, column);
      return b === true ? '✓' : b === null ? 'NULL' : '';
    },
    toCopyText: defaultText,
    filterFn: booleanFilter,
  },
  {
    name: 'core-badge',
    dataTypes: ['badge'],
    renderCell: ({ value, column }) => (value === null || value === undefined || value === '' ? null : <Chip value={value} colors={column.colors} />),
    measureWidth: (value, _column, measure) => (value === null || value === undefined || value === '' ? 0 : chipWidth(value, measure)),
  },
  {
    name: 'core-list',
    dataTypes: ['list'],
    renderCell: ({ value, column }) =>
      Array.isArray(value) && value.length ? (
        <span className="kz-grid-chips">
          {value.map((v, i) => (
            <Chip key={i} value={v} colors={column.colors} />
          ))}
        </span>
      ) : null,
    toText: value => (Array.isArray(value) ? value.join('    ') : ''),
    toCopyText: value => (Array.isArray(value) ? value.join(', ') : defaultText(value)),
    // The inverse of toCopyText (split on commas, duplicate tags merged). Like TagEditor, empty gives [] with allowEmpty or NULL if nullable. With options and disableFree, tags not in the list are rejected
    fromCopyText: (text, column) => {
      const tags = [
        ...new Set(
          text
            .split(',')
            .map(t => t.trim())
            .filter(Boolean),
        ),
      ];
      if (!tags.length) return column.allowEmpty ? { value: [] } : column.nullable ? { value: null } : undefined;
      const options = column.options;
      if (column.disableFree && options && tags.some(t => !options.includes(t))) return undefined;
      return { value: tags };
    },
    measureWidth: (value, _column, measure) => (Array.isArray(value) ? value.reduce((sum: number, v, i) => sum + chipWidth(v, measure) + (i ? CHIP_GAP : 0), 0) : 0),
    editor: TagEditor,
  },
];

export type CellHandler = Omit<KazamapGridPlugin, 'name' | 'dataTypes'>;

/** dataType → rendering and editing. Later plugins override earlier ones field by field */
export const resolveHandlers = (plugins: KazamapGridPlugin[] = [], locale: GridLocale): Map<string, CellHandler> => {
  const handlers = new Map<string, CellHandler>();
  for (const { name: _name, dataTypes, ...handler } of [...corePlugins(locale), ...plugins]) {
    const defined = Object.fromEntries(Object.entries(handler).filter(([, v]) => v !== undefined));
    for (const t of dataTypes) handlers.set(t, { ...handlers.get(t), ...defined });
  }
  return handlers;
};

/**
 * Marks columns where the user wrote `cell`. TanStack fills in a default cell (renderValue) for columns without one,
 * so columnDef.cell after TanStack cannot tell (a Symbol key survives spreading)
 */
export const USER_CELL = Symbol('kazamap-grid.userCell');

/** Whether the user wrote `cell` for the column (such columns render with cell, not the plugin's renderCell) */
export const hasUserCell = (colDef: object): boolean => (colDef as { [USER_CELL]?: boolean })[USER_CELL] === true;

/** The column's filterFn: if the column has none, a choice filter (enum, distinct), otherwise the plugin's. Columns with a user cell are marked */
export const prepareColumns = <TData,>(columns: KazamapColumnDef<TData, any>[], handlers: Map<string, CellHandler>): ColumnDef<TData, any>[] =>
  columns.map(col => {
    const group = col as { columns?: KazamapColumnDef<TData, any>[] };
    if (group.columns) return { ...col, columns: prepareColumns(group.columns, handlers) } as ColumnDef<TData, any>;
    const c = withChoiceFilters(col);
    const handlerFilter = c.dataType ? handlers.get(c.dataType)?.filterFn : undefined;
    // Columns with booleanValues are read in that form (unless a plugin replaced the boolean filterFn)
    const filterFn = handlerFilter === booleanFilter && c.booleanValues ? booleanFilterOf(c) : handlerFilter;
    const withFilter = filterFn && !c.filterFn ? { ...c, filterFn } : c;
    return (col.cell === undefined ? withFilter : { ...withFilter, [USER_CELL]: true }) as ColumnDef<TData, any>;
  });

/** Column id → accessorKey (as in TanStack, without an id the id is the accessorKey with "." replaced by "_") */
export const accessorPaths = <TData,>(columns: KazamapColumnDef<TData, any>[]): Map<string, string> => {
  const paths = new Map<string, string>();
  const walk = (defs: KazamapColumnDef<TData, any>[]) =>
    defs.forEach(c => {
      const def = c as { id?: string; accessorKey?: unknown; columns?: KazamapColumnDef<TData, any>[] };
      if (def.columns) return walk(def.columns);
      if (typeof def.accessorKey === 'string') paths.set(def.id ?? def.accessorKey.replaceAll('.', '_'), def.accessorKey);
    });
  walk(columns);
  return paths;
};

/** Text put on the clipboard when copying a cell (NULL becomes an empty string) */
export const copyTextOf = (value: unknown, column: KazamapColumnDef<any>, handler: CellHandler | undefined): string => {
  if (value === null || value === undefined) return '';
  return (handler?.toCopyText ?? handler?.toText)?.(value, column) ?? defaultText(value);
};
