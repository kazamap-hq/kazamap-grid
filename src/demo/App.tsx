import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Geometry } from 'geojson';
import { KazamapGrid } from '../core/KazamapGrid';
import { applyEdits, conflictsOf, getPath, pendingCount } from '../core/edit_buffer';
import type { Map as MapLibreMap } from 'maplibre-gl';
import { geometryPlugin, useSpatialGridSync } from '../plugins/geometry';
import { GRID_LOCALE_EN, GRID_LOCALE_JA, createGridLocale } from '../core/locales';
import type {
  KazamapColumnDef,
  ColumnState,
  DistinctFilterScope,
  DistinctValue,
  EditBuffer,
  GridApi,
  GridDataSource,
  GridQuery,
  GridSelectAllState,
  GridTheme,
  GridToolbarContext,
  LoadDistinctValuesParams,
} from '../types';
import { createFakeServer, type FakeTable } from './fake_server';
import { createMillionTable } from './million';
import { SHELTER_SOURCE, ShelterMap } from './ShelterMap';
import { EntityDemo } from './EntityDemo';
import { ColumnNameDemo } from './ColumnNameDemo';

export interface ShelterRecord {
  kz_uid: string;
  name: string | null;
  category: 'Evacuation Area' | 'Temporary Shelter' | 'Emergency Hub' | 'First Aid' | null;
  capacity: number | null;
  geom: Geometry | null;
  status: 'active' | 'standby' | 'closed' | null;
  neighborhood: string | null;
  tags: string[] | null;
  updated_at: string | null;
  has_power: boolean | null;
  note: string | null;
}

const pt = (lng: number, lat: number): Geometry => ({ type: 'Point', coordinates: [lng, lat] });

/** n-sided polygon with radius r (m) around the center */
const area = (lng: number, lat: number, r: number, n = 8): Geometry => {
  const ring = Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    return [lng + (r * Math.cos(a)) / (111320 * Math.cos((lat * Math.PI) / 180)), lat + (r * Math.sin(a)) / 110540];
  }).map(([x, y]) => [Number(x.toFixed(6)), Number(y.toFixed(6))]);
  return { type: 'Polygon', coordinates: [[...ring, ring[0]]] };
};

const path = (...coords: [number, number][]): Geometry => ({ type: 'LineString', coordinates: coords });

const baseData: Omit<ShelterRecord, 'has_power' | 'note'>[] = [
  {
    kz_uid: 'kz_9a8f12c',
    name: 'Golden Gate Park Polo Field (John F Kennedy Dr, San Francisco, CA)',
    category: 'Evacuation Area',
    capacity: 45000,
    geom: area(-122.493, 37.7685, 450, 12),
    status: 'active',
    neighborhood: 'Golden Gate Park',
    tags: ['Outdoor', 'Helipad', 'Water'],
    updated_at: '2026-10-09',
  },
  {
    kz_uid: 'kz_3f8b77a',
    name: 'Mission High School Gymnasium',
    category: 'Temporary Shelter',
    capacity: 1200,
    geom: pt(-122.4271, 37.7617),
    status: 'active',
    neighborhood: 'Mission',
    tags: ['Indoor', 'AED', 'Accessible'],
    updated_at: '2026-10-11',
  },
  {
    kz_uid: 'kz_e4a110d',
    name: 'Presidio Main Post Parade Ground',
    category: 'Evacuation Area',
    capacity: 82000,
    geom: area(-122.4573, 37.8003, 500, 10),
    status: 'active',
    neighborhood: 'Presidio',
    tags: ['Outdoor', 'Supplies'],
    updated_at: '2026-10-08',
  },
  {
    kz_uid: 'kz_77c229e',
    name: 'Mission Dolores Park Safety Zone',
    category: 'Evacuation Area',
    capacity: 32000,
    geom: area(-122.4276, 37.7596, 250, 8),
    status: 'active',
    neighborhood: 'Mission',
    tags: ['Outdoor', 'Water', 'Pets OK'],
    updated_at: '2026-10-12',
  },
  {
    kz_uid: 'kz_55d882f',
    name: 'Market Street Emergency Corridor (Embarcadero to Civic Center)',
    category: 'Emergency Hub',
    capacity: 2500,
    geom: path([-122.3964, 37.7946], [-122.4075, 37.7869], [-122.4194, 37.7793]),
    status: 'standby',
    neighborhood: 'Downtown',
    tags: ['Outdoor'],
    updated_at: '2026-09-30',
  },
  {
    kz_uid: 'kz_11b993a',
    name: 'Chinatown Community Center',
    category: 'First Aid',
    capacity: 600,
    geom: pt(-122.4078, 37.7941),
    status: 'active',
    neighborhood: 'Chinatown',
    tags: ['Indoor', 'AED', 'Accessible'],
    updated_at: '2026-10-01',
  },
  {
    kz_uid: 'kz_88f001b',
    name: 'Moscone Center North Hall',
    category: 'Temporary Shelter',
    capacity: 5000,
    geom: area(-122.4016, 37.784, 80, 6),
    status: 'active',
    neighborhood: 'SoMa',
    tags: ['Indoor', 'Pets OK'],
    updated_at: '2026-10-05',
  },
  {
    kz_uid: 'kz_22c334d',
    name: 'Kezar Pavilion',
    category: 'Temporary Shelter',
    capacity: 3800,
    geom: pt(-122.4553, 37.7669),
    status: 'closed',
    neighborhood: 'Golden Gate Park',
    tags: ['Indoor', 'AED', 'Supplies'],
    updated_at: '2026-08-15',
  },
  {
    kz_uid: 'kz_66a778e',
    name: 'Crissy Field Emergency Helipad',
    category: 'Emergency Hub',
    capacity: 150,
    geom: area(-122.466, 37.804, 60, 4),
    status: 'active',
    neighborhood: 'Presidio',
    tags: null,
    updated_at: '2026-10-10',
  },
  {
    kz_uid: 'kz_44e559f',
    name: 'Alamo Square Park',
    category: 'Evacuation Area',
    capacity: null,
    geom: area(-122.4346, 37.7764, 120, 8),
    status: 'active',
    neighborhood: 'Western Addition',
    tags: [],
    updated_at: '2026-10-04',
  },
  {
    kz_uid: 'kz_99d112c',
    name: 'Union Square Plaza Staging Area',
    category: null,
    capacity: 3000,
    geom: pt(-122.4075, 37.788),
    status: 'active',
    neighborhood: 'Downtown',
    tags: ['Outdoor', 'Pets OK', 'AED'],
    updated_at: '2026-10-07',
  },
  {
    kz_uid: 'kz_33b445a',
    name: 'Embarcadero Evacuation Route (Oracle Park to Pier 39)',
    category: 'Emergency Hub',
    capacity: 0,
    geom: path([-122.388, 37.779], [-122.3895, 37.79], [-122.394, 37.796], [-122.403, 37.805]),
    status: 'active',
    neighborhood: '',
    tags: ['Outdoor'],
    updated_at: '2026-09-28',
  },
  {
    kz_uid: 'kz_77f889b',
    name: 'McLaren Park Upper Reservoir Meadow',
    category: 'Evacuation Area',
    capacity: 55000,
    geom: area(-122.421, 37.718, 350, 10),
    status: 'active',
    neighborhood: 'Excelsior',
    tags: ['Outdoor', 'Water', 'Supplies', 'Pets OK'],
    updated_at: '2026-10-11T23:30:00Z',
  },
  {
    kz_uid: 'kz_55a223d',
    name: 'Bill Graham Civic Auditorium',
    category: 'Temporary Shelter',
    capacity: 4200,
    geom: pt(-122.4177, 37.7785),
    status: null,
    neighborhood: 'Civic Center',
    tags: ['Indoor', 'AED'],
    updated_at: null,
  },
  {
    kz_uid: 'kz_11e667f',
    name: 'Stern Grove and Pine Lake Park',
    category: 'Evacuation Area',
    capacity: 120000,
    geom: area(-122.48, 37.7355, 600, 12),
    status: 'active',
    neighborhood: 'Sunset',
    tags: ['Outdoor', 'Helipad', 'Water', 'Supplies'],
    updated_at: '2026-10-10',
  },
  {
    kz_uid: 'kz_88d990e',
    name: 'Bayview Opera House',
    category: 'Temporary Shelter',
    capacity: 1100,
    geom: pt(-122.389, 37.733),
    status: 'closed',
    neighborhood: null,
    tags: ['Indoor', 'Accessible'],
    updated_at: '2026-07-20',
  },
  {
    kz_uid: 'kz_22a114b',
    name: null,
    category: 'Emergency Hub',
    capacity: 15000,
    geom: area(-122.37, 37.823, 300, 8),
    status: 'active',
    neighborhood: 'Treasure Island',
    tags: ['Outdoor', 'Helipad', 'Pets OK'],
    updated_at: '2026-10-02',
  },
  {
    kz_uid: 'kz_44c335c',
    name: 'Mission Bay Community Health Center',
    category: 'First Aid',
    capacity: 850,
    geom: pt(-122.391, 37.768),
    status: 'active',
    neighborhood: 'Mission Bay',
    tags: ['Indoor', 'AED', 'Accessible', 'Supplies'],
    updated_at: '2026-10-09',
  },
  {
    kz_uid: 'kz_66b556d',
    name: 'Pier 70 Waterfront Staging Area',
    category: 'Evacuation Area',
    capacity: 28000,
    geom: area(-122.383, 37.76, 200, 8),
    status: 'active',
    neighborhood: 'Dogpatch',
    tags: ['Outdoor', 'Pets OK'],
    updated_at: '2026-10-06',
  },
  {
    kz_uid: 'kz_99f778a',
    name: 'Sunset Recreation Center',
    category: 'Temporary Shelter',
    capacity: 1400,
    geom: null,
    status: 'active',
    neighborhood: 'Sunset',
    tags: ['Indoor', 'AED'],
    updated_at: '2026-10-11',
  },
];

const NOTES = ['Needs inspection', null, 'Locked at night', '', 'Parking available'];

// Backup power (NULL means not surveyed) and note (text floating filter). One row uses a timestamp
const mockData: ShelterRecord[] = baseData.map((r, i) => ({
  ...r,
  updated_at: i === 1 ? '2026-10-11T18:45:00-07:00' : r.updated_at,
  has_power: i % 3 === 0 ? true : i % 3 === 1 ? false : i % 5 === 2 ? null : true,
  note: NOTES[i % NOTES.length],
}));

const demoButton: React.CSSProperties = {
  padding: '4px 12px',
  borderRadius: '6px',
  border: '1px solid var(--kz-grid-border, #cbd5e1)',
  background: 'var(--kz-grid-bg, #fff)',
  color: 'var(--kz-grid-text, #0f172a)',
  cursor: 'pointer',
  fontSize: '12px',
  fontWeight: 600,
};

/** Mock of counting distinct values on a server (takes the search text and the other columns' filters, responds after a short delay) */
const fetchNeighborhoods = (records: ShelterRecord[], { search, signal }: LoadDistinctValuesParams): Promise<DistinctValue[]> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      const counts = new Map<string | null, number>();
      // Empty strings and NULL count as blank (null)
      records.filter(r => (r.neighborhood ?? '').includes(search)).forEach(r => counts.set(r.neighborhood || null, (counts.get(r.neighborhood || null) ?? 0) + 1));
      resolve([...counts].map(([value, count]) => ({ value, count })));
    }, 400);
    signal.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(signal.reason);
    });
  });

// The theme prop changes colors, font size, padding and row height
const customTheme: GridTheme = {
  accentColor: '#059669',
  selectedRowBackground: 'light-dark(#ecfdf5, rgba(6, 78, 59, 0.35))',
  fontSize: '14px',
  cellPaddingX: '16px',
  rowHeightCompact: 36,
  rowHeightComfortable: 52,
};

// Drives the grid from a custom toolbar
const customToolbar = (ctx: GridToolbarContext<ShelterRecord>) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '6px 12px', borderBottom: '1px solid var(--kz-grid-border)' }}>
    <b>Custom toolbar</b>
    <span style={{ fontFamily: 'monospace', color: 'var(--kz-grid-text-muted)' }}>
      {ctx.shownRows} / {ctx.totalRows}
    </span>
    <button style={demoButton} onClick={() => ctx.setDensity(ctx.density === 'compact' ? 'comfortable' : 'compact')}>
      Density: {ctx.density}
    </button>
    <button style={demoButton} onClick={ctx.autoSizeAllColumns}>
      Autosize all columns
    </button>
    <button style={demoButton} disabled={!ctx.filterCount} onClick={ctx.clearFilters}>
      Clear filters
    </button>
    <span style={{ flex: 1 }} />
    {ctx.saveDefaults && (
      <button style={demoButton} onClick={ctx.saveDefaults}>
        Save
      </button>
    )}
    {ctx.toggleColumnsPanel && (
      <button style={demoButton} onClick={ctx.toggleColumnsPanel}>
        Columns {ctx.isColumnsPanelOpen ? '▶' : '◀'}
      </button>
    )}
  </div>
);

const DEFAULTS_KEY = 'kazamap-grid-demo:column-state';

/**
 * local: all rows in data. manual: a fake server filters and sorts, and only the first MANUAL_PAGE_SIZE rows go to data (manualFiltering)
 * remote: one million rows loaded in blocks through dataSource
 */
type DataMode = 'local' | 'manual' | 'remote';
const MANUAL_PAGE_SIZE = 15;

const recordsTableOf = (records: ShelterRecord[]): FakeTable<ShelterRecord> => ({
  count: records.length,
  rowAt: i => records[i],
  valueOf: (i, columnId) => getPath(records[i], columnId),
});

const loadDefaults = (): Partial<ColumnState> | undefined => {
  try {
    const json = localStorage.getItem(DEFAULTS_KEY);
    return json ? JSON.parse(json) : undefined;
  } catch {
    return undefined;
  }
};

export const App: React.FC = () => {
  // Starts from the OS setting (without .dark / .light the grid follows the OS)
  const [isDark, setIsDark] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches);
  const [themeName, setThemeName] = useState<'default' | 'custom'>('default');
  const [toolbarMode, setToolbarMode] = useState<'default' | 'custom' | 'none'>('default');
  const [selectedInfo, setSelectedInfo] = useState<string>('none');
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [records, setRecords] = useState(mockData);
  const [edits, setEdits] = useState<EditBuffer>({});
  const [editorScope, setEditorScope] = useState<'grid' | 'viewport'>('grid');
  const [selectionMode, setSelectionMode] = useState<'single' | 'multiple' | false>('multiple');
  // Mouse selection unit ('cell' selects a cell range), and display of the range and hovered cell
  const [selectionUnit, setSelectionUnit] = useState<'row' | 'cell'>('row');
  const [cellRangeText, setCellRangeText] = useState('');
  const [hoveredCellText, setHoveredCellText] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [grouped, setGrouped] = useState(false);
  const [dataMode, setDataMode] = useState<DataMode>('local');
  const [distinctFilters, setDistinctFilters] = useState<DistinctFilterScope>('others');
  const gridApi = useRef<GridApi>(null);
  // Map sync (no map with one million rows)
  const [showMap, setShowMap] = useState(true);
  const [mapInstance, setMapInstance] = useState<MapLibreMap | null>(null);
  const [geomEditable, setGeomEditable] = useState(true);
  const mapShown = showMap && dataMode !== 'remote';
  const sync = useSpatialGridSync<ShelterRecord>({
    map: mapShown ? mapInstance : null,
    sourceId: SHELTER_SOURCE,
    featureIdKey: 'kz_uid',
    selectedRowIds: selectedIds,
    onSelectionChange: setSelectedIds,
    apiRef: gridApi,
  });
  // The map shows shapes with pending edits applied
  const mapRecords = useMemo(
    () =>
      applyEdits(
        records,
        edits,
        r => r.kz_uid,
        id => id,
      ),
    [records, edits],
  );
  // Locale and time zone are passed in (empty means the browser's time zone)
  const [lang, setLang] = useState<'ja' | 'en'>('en');
  const [timeZone, setTimeZone] = useState('');
  const locale = useMemo(() => createGridLocale({ timeZone: timeZone || undefined }, lang === 'ja' ? GRID_LOCALE_JA : GRID_LOCALE_EN), [lang, timeZone]);
  // initialColumnState is only read on the first render, so clearing the defaults changes the key to remount
  const [defaults, setDefaults] = useState(loadDefaults);
  const [gridKey, setGridKey] = useState(0);
  const clearDefaults = () => {
    localStorage.removeItem(DEFAULTS_KEY);
    setDefaults(undefined);
    setGridKey(k => k + 1);
    showToast('🧹 Cleared the saved defaults');
  };
  // Plugins are not recreated on every render
  const plugins = useMemo(() => [geometryPlugin({ editorScope })], [editorScope]);
  const pending = pendingCount(edits);

  const saveEdits = () => {
    // In this demo the column id equals the accessorKey
    if (dataMode === 'remote') {
      const next = million.save(edits);
      millionRef.current = next;
      setMillion(next);
      // Clear the edits after the visible rows have reloaded (clearing first would show the unsaved values until they arrive)
      const saved = edits;
      void gridApi.current?.refresh().then(() => setEdits(e => (e === saved ? {} : e)));
    } else {
      setRecords(rs =>
        applyEdits(
          rs,
          edits,
          r => r.kz_uid,
          id => id,
        ),
      );
      setEdits({});
    }
    showToast(`💾 Saved ${pending} change${pending === 1 ? '' : 's'}`);
  };

  // .dark / .light override the OS setting
  useEffect(() => {
    document.body.classList.toggle('dark', isDark);
    document.body.classList.toggle('light', !isDark);
  }, [isDark]);
  const toggleDark = () => setIsDark(prev => !prev);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 2500);
  };

  // The grid rebuilds its columns whenever the column definitions change, so they are memoized
  const columns = useMemo(
    (): KazamapColumnDef<ShelterRecord>[] => [
      {
        accessorKey: 'kz_uid',
        header: 'UID',
        dataType: 'string',
        size: 110,
        pinned: 'left',
        // Unique values, so no filter
        floatingFilter: { enabled: false },
        cell: info => <code style={{ fontFamily: 'monospace', color: 'var(--kz-grid-text-muted)' }}>{info.getValue() as string}</code>,
      },
      {
        accessorKey: 'name',
        header: 'Facility name',
        dataType: 'string',
        size: 240,
        editable: true,
        nullable: true,
        // Values are nearly unique, so a contains text input instead of a value list
        floatingFilter: { operator: 'contains' },
        cell: info => <span style={{ fontWeight: 600 }}>{info.getValue() as string}</span>,
      },
      {
        accessorKey: 'category',
        header: 'Category',
        // No colors given, so colors are assigned from the values automatically
        dataType: 'badge',
        size: 140,
        editable: true,
        options: ['Evacuation Area', 'Temporary Shelter', 'Emergency Hub', 'First Aid'],
        floatingFilter: { distinct: true },
      },
      {
        accessorKey: 'neighborhood',
        header: 'Neighborhood',
        dataType: 'string',
        size: 150,
        editable: true,
        // The value list comes from the server (a mock here). Selection from the list only (no free input)
        floatingFilter: { disableFree: true, loadDistinctValues: params => fetchNeighborhoods(records, params) },
      },
      {
        accessorKey: 'capacity',
        header: 'Capacity',
        dataType: 'number',
        size: 130,
        editable: true,
        // Initial operator is a range (between)
        floatingFilter: { operator: 'between' },
        cell: info => (
          <span>
            {/* The grid renders null as NULL, so null never reaches here */}
            <b style={{ fontFamily: 'monospace' }}>{(info.getValue() as number).toLocaleString()}</b> people
          </span>
        ),
      },
      {
        accessorKey: 'geom',
        header: 'Geometry',
        dataType: 'geometry',
        size: 170,
        // When not editable, double-clicking the cell zooms the map to this shape (when editable, use the button next to the cell)
        editable: geomEditable,
        nullable: true,
      },
      {
        accessorKey: 'status',
        header: 'Status',
        dataType: 'badge',
        size: 110,
        editable: true,
        options: ['active', 'standby', 'closed'],
        colors: { active: '#10b981', standby: '#f59e0b', closed: '#ef4444' },
        floatingFilter: { distinct: true },
      },
      {
        accessorKey: 'tags',
        header: 'Tags',
        // The value list counts each element. Rows containing any of the selected values remain (with match: 'all', rows containing all of them)
        dataType: 'list',
        size: 260,
        editable: true,
        allowEmpty: true,
        colors: { Accessible: '#db2777', AED: '#dc2626' },
        // Tags not in the list get a red strikethrough and cannot be committed
        options: ['Indoor', 'Outdoor', 'AED', 'Water', 'Supplies', 'Pets OK', 'Helipad', 'Accessible'],
        disableFree: true,
      },
      {
        accessorKey: 'updated_at',
        header: 'Last updated',
        dataType: 'date',
        size: 140,
        editable: true,
        nullable: true,
      },
      {
        accessorKey: 'has_power',
        header: 'Backup power',
        dataType: 'boolean',
        size: 110,
        editable: true,
        // The checkbox cycles NULL (not surveyed) → yes → no → NULL
        nullable: true,
        booleanLabels: { true: 'Yes', false: 'No' },
      },
      {
        accessorKey: 'note',
        header: 'Notes',
        // Columns without a dataType get a contains text input (applied after 500ms)
        size: 140,
        editable: true,
        nullable: true,
        floatingFilter: { debounceMs: 500 },
      },
    ],
    [geomEditable, records],
  );

  // Fake server (column types do not change, so it is created from the initial column definitions)
  const recordsTable = useMemo(() => recordsTableOf(records), [records]);
  const recordsTableRef = useRef(recordsTable);
  recordsTableRef.current = recordsTable;
  const [million, setMillion] = useState(() => createMillionTable());
  const millionRef = useRef(million);
  millionRef.current = million;
  const [recordsServer] = useState(() =>
    createFakeServer(
      () => recordsTableRef.current,
      columns,
      () => 600,
    ),
  );
  const [millionServer] = useState(() =>
    createFakeServer(
      () => millionRef.current,
      columns,
      () => 200 + Math.random() * 400,
    ),
  );
  // When the server filters, distinct values also come from the server (one function given to the grid serves every distinct column; neighborhood's own one takes precedence)
  const server = dataMode === 'remote' ? millionServer : recordsServer;

  // manual: refetch whenever the query changes (the previous fetch is aborted)
  const [manualRows, setManualRows] = useState<ShelterRecord[]>([]);
  const [manualCount, setManualCount] = useState(0);
  const [manualLoading, setManualLoading] = useState(false);
  const manualQuery = useRef<GridQuery>({ filters: [], sorting: [] });
  const manualAbort = useRef<AbortController | null>(null);
  const fetchManual = (query: GridQuery) => {
    manualQuery.current = query;
    manualAbort.current?.abort();
    const controller = new AbortController();
    manualAbort.current = controller;
    setManualLoading(true);
    recordsServer.getRows({ ...query, startRow: 0, endRow: MANUAL_PAGE_SIZE, signal: controller.signal }).then(
      res => {
        setManualRows(res.rows);
        setManualCount(res.totalCount);
        setManualLoading(false);
      },
      () => {
        if (controller.signal.aborted) return;
        setManualLoading(false);
        showToast('⚠️ Failed to load (press “Reload” to try again)');
      },
    );
  };
  // Refetch when saving changes records
  useEffect(() => {
    if (dataMode === 'manual') fetchManual(manualQuery.current);
  }, [recordsTable]); // eslint-disable-line react-hooks/exhaustive-deps

  // Cells whose data value changed while being edited (try "Update by someone else"). The row is marked
  const conflicts = useMemo(
    () =>
      dataMode === 'remote'
        ? {}
        : conflictsOf(
            dataMode === 'manual' ? manualRows : records,
            edits,
            r => r.kz_uid,
            id => id,
          ),
    [dataMode, manualRows, records, edits],
  );
  const conflictClassName = useCallback((_row: ShelterRecord, rowId: string) => (rowId in conflicts ? 'demo-row-conflict' : undefined), [conflicts]);
  // Simulates another user saving (changes capacity and status of the first 3 rows)
  const updateByOthers = () => {
    setRecords(rs => rs.map((r, i) => (i < 3 ? { ...r, capacity: (r.capacity ?? 0) + 100, status: r.status === 'active' ? ('standby' as const) : ('active' as const) } : r)));
    showToast('👥 Someone else updated the capacity and status of the first 3 rows');
  };

  // remote: getRows reads the current million, so the dataSource is not recreated (after saving, gridApi.refresh() reloads the current position)
  const dataSource = useMemo<GridDataSource<ShelterRecord>>(
    () => ({
      getRows: params => millionServer.getRows(params),
      getRowIndex: (rowId, query) => millionServer.getRowIndex(rowId, query),
      blockSize: 100,
      maxBlocks: 50,
    }),
    [millionServer],
  );
  // remote: the header checkbox means all rows matching the query (bulk actions send the query and the deselected rows to the server)
  const [selectAll, setSelectAll] = useState<GridSelectAllState | null>(null);
  // Makes the fake server fail at a set rate (to try failed rows, retry and onError)
  const [failRate, setFailRate] = useState(0);
  recordsServer.failRate = millionServer.failRate = failRate;
  // remote: jump to a row that is not loaded (apiRef.locateRow → dataSource.getRowIndex)
  const [locateId, setLocateId] = useState('m0654321');
  const locate = (focus: boolean) => {
    gridApi.current?.locateRow(locateId, { focus }).then(
      ok => {
        if (!ok) showToast(`🔎 ${locateId} does not match the current filters`);
      },
      () => showToast(`⚠️ Could not get the position of ${locateId}`),
    );
  };

  // Column groups (everything except UID in 3 groups). The filter row stays a single row
  const groupedColumns = useMemo((): KazamapColumnDef<ShelterRecord>[] => {
    const byId = (...ids: string[]) => ids.map(id => columns.find(c => (c as { accessorKey?: string }).accessorKey === id)!);
    return [
      columns[0],
      { id: 'g_basic', header: 'Basic info', columns: byId('name', 'category', 'neighborhood') },
      { id: 'g_ops', header: 'Operations', columns: byId('capacity', 'geom', 'status', 'tags', 'has_power') },
      { id: 'g_meta', header: 'Admin', columns: byId('updated_at', 'note') },
    ];
  }, [columns]);

  return (
    <div style={{ maxWidth: '1200px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Header bar */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div>
          <h1 style={{ fontSize: '20px', fontWeight: 800, letterSpacing: '-0.02em', display: 'flex', alignItems: 'center', gap: '8px' }}>
            kazamap-grid demo
            <span style={{ fontSize: '11px', fontWeight: 600, padding: '2px 8px', borderRadius: '999px', background: '#2563eb', color: '#fff' }}>React 19</span>
          </h1>
          <p style={{ fontSize: '12px', color: 'var(--kz-grid-text-muted)', marginTop: '2px' }}>
            💡 <b>Tip:</b> <b>Double-click</b> the right edge of a column header to fit the column to its content.
          </p>
        </div>

        <button
          onClick={toggleDark}
          style={{
            padding: '6px 14px',
            borderRadius: '8px',
            border: '1px solid var(--kz-grid-border, #cbd5e1)',
            background: 'var(--kz-grid-bg, #fff)',
            color: 'var(--kz-grid-text, #0f172a)',
            cursor: 'pointer',
            fontSize: '12px',
            fontWeight: 600,
          }}
        >
          {isDark ? '☀️ Light Mode' : '🌙 Dark Mode'}
        </button>
      </div>

      {/* Grid Mount Container */}
      <div style={{ height: '620px', width: '100%' }}>
        <KazamapGrid
          // getRowId, selection, hover, apiRef, onGeometryFocus (the map's row id is kz_uid)
          {...sync.gridProps}
          onGeometryFocus={mapShown ? sync.gridProps.onGeometryFocus : undefined}
          key={`${gridKey}:${dataMode}`}
          initialColumnState={defaults}
          {...(dataMode === 'remote' ? { dataSource } : { data: dataMode === 'manual' ? manualRows : records })}
          manualFiltering={dataMode === 'manual'}
          manualSorting={dataMode === 'manual'}
          onQueryChange={dataMode === 'manual' ? fetchManual : undefined}
          rowCount={dataMode === 'manual' ? manualCount : undefined}
          loading={dataMode === 'manual' && manualLoading}
          onError={(_error, params) => showToast(`⚠️ Failed to load rows ${params.startRow}–${params.endRow - 1}`)}
          loadDistinctValues={dataMode === 'local' ? undefined : server.loadDistinctValues}
          distinctFilters={distinctFilters}
          edits={edits}
          onEditsChange={setEdits}
          getRowClassName={conflictClassName}
          plugins={plugins}
          locale={locale}
          theme={themeName === 'custom' ? customTheme : undefined}
          toolbar={toolbarMode === 'none' ? false : toolbarMode === 'custom' ? customToolbar : undefined}
          columns={grouped ? groupedColumns : columns}
          density="compact"
          enableFloatingFilter={true}
          enableColumnsToolPanel={true}
          virtualized={true}
          onRowClick={row => setSelectedInfo(`${row.name} (${row.kz_uid})`)}
          rowSelection={selectionMode}
          selectionMode={selectionUnit}
          onCellRangeChange={range => setCellRangeText(range ? `${range.rowIds.length} rows × ${range.columnIds.length} columns (${range.columnIds.join(', ')})` : '')}
          onCellHover={cell => setHoveredCellText(cell ? `${cell.rowId} / ${cell.columnId}` : '')}
          selectAll={selectAll}
          onSelectAllChange={setSelectAll}
          onCellValueChange={({ columnId, oldValue, newValue }) => {
            const text = (v: unknown) => (Array.isArray(v) ? `[${v.join(', ')}]` : v !== null && typeof v === 'object' ? ((v as { type?: string }).type ?? 'object') : String(v));
            showToast(`✏️ Changed [${columnId}]: "${text(oldValue)}" → "${text(newValue)}"`);
          }}
          onSaveDefaults={(state: ColumnState) => {
            localStorage.setItem(DEFAULTS_KEY, JSON.stringify(state));
            setDefaults(state);
            showToast('📌 Saved the column settings (visibility, order, pinning, width, density, filters, sorting)');
          }}
        />
      </div>

      {mapShown && (
        <div style={{ height: '380px' }}>
          <ShelterMap records={mapRecords} onMap={setMapInstance} />
        </div>
      )}

      {/* Footer Info */}
      <div style={{ fontSize: '12px', color: 'var(--kz-grid-text-muted)', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 20px' }}>
        <span>
          Clicked row: <b>{selectedInfo}</b>
        </span>
        <span>
          Hover: <b>{sync.hoveredRowId ?? 'none'}</b>
        </span>
        {selectAll && (
          <span>
            Select all: <b>every matching row{selectAll.excludedIds.length ? ` (except ${selectAll.excludedIds.length})` : ''}</b>
          </span>
        )}
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
          <input type="checkbox" checked={showMap} disabled={dataMode === 'remote'} onChange={e => setShowMap(e.target.checked)} />
          Map
        </label>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
          <input type="checkbox" checked={geomEditable} onChange={e => setGeomEditable(e.target.checked)} />
          Editable shapes
        </label>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
          Data
          <select
            value={dataMode}
            onChange={e => {
              setDataMode(e.target.value as DataMode);
              setEdits({});
              setSelectedIds([]);
              setSelectAll(null);
            }}
          >
            <option value="local">Local (data)</option>
            <option value="manual">Server-side filtering (manual, first {MANUAL_PAGE_SIZE} rows)</option>
            <option value="remote">1M rows (dataSource)</option>
          </select>
        </label>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
          Value list
          <select value={distinctFilters} onChange={e => setDistinctFilters(e.target.value as DistinctFilterScope)}>
            <option value="others">Apply other columns' filters</option>
            <option value="none">All rows</option>
          </select>
        </label>
        <button disabled={dataMode === 'local'} onClick={() => void gridApi.current?.refresh()} style={demoButton}>
          Reload
        </button>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
          Server failures
          <select value={failRate} disabled={dataMode === 'local'} onChange={e => setFailRate(Number(e.target.value))}>
            <option value={0}>None</option>
            <option value={0.3}>30%</option>
            <option value={1}>All</option>
          </select>
        </label>
        {dataMode === 'remote' && (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <input value={locateId} onChange={e => setLocateId(e.target.value)} style={{ width: '90px' }} aria-label="Row id" />
            <button onClick={() => locate(false)} style={demoButton}>
              Go to
            </button>
            <button onClick={() => locate(true)} style={demoButton}>
              Focus
            </button>
          </span>
        )}
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
          Language
          <select value={lang} onChange={e => setLang(e.target.value as 'ja' | 'en')}>
            <option value="ja">日本語</option>
            <option value="en">English</option>
          </select>
        </label>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
          Time zone
          <select value={timeZone} onChange={e => setTimeZone(e.target.value)}>
            <option value="">Browser</option>
            <option value="America/Los_Angeles">America/Los_Angeles</option>
            <option value="America/New_York">America/New_York</option>
            <option value="UTC">UTC</option>
            <option value="Asia/Tokyo">Asia/Tokyo</option>
          </select>
        </label>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
          Shape editor area
          <select value={editorScope} onChange={e => setEditorScope(e.target.value as 'grid' | 'viewport')}>
            <option value="grid">Whole grid</option>
            <option value="viewport">Whole viewport</option>
          </select>
        </label>
        <button disabled={!defaults} onClick={clearDefaults} style={demoButton}>
          Clear saved defaults
        </button>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
          Row selection
          <select
            value={String(selectionMode)}
            onChange={e => {
              setSelectionMode(e.target.value === 'false' ? false : (e.target.value as 'single' | 'multiple'));
              setSelectedIds([]);
            }}
          >
            <option value="multiple">multiple</option>
            <option value="single">single</option>
            <option value="false">none</option>
          </select>
        </label>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
          Selection unit
          <select value={selectionUnit} onChange={e => setSelectionUnit(e.target.value as 'row' | 'cell')}>
            <option value="row">row</option>
            <option value="cell">cell</option>
          </select>
        </label>
        <span data-testid="cell-range">Range: {cellRangeText || '—'}</span>
        <span data-testid="cell-hover">Hovered cell: {hoveredCellText || '—'}</span>
        {/* Stands in for changing the selection from the map (controlled) */}
        <button disabled={!selectionMode} onClick={() => setSelectedIds(selectionMode === 'single' ? ['kz_e4a110d'] : ['kz_9a8f12c', 'kz_e4a110d', 'kz_gone'])} style={demoButton}>
          Select from outside
        </button>
        <span>
          Selected: <b>{selectedIds.length}</b>
        </span>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
          Theme
          <select value={themeName} onChange={e => setThemeName(e.target.value as 'default' | 'custom')}>
            <option value="default">Default</option>
            <option value="custom">Emerald, 14px, roomy</option>
          </select>
        </label>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
          Toolbar
          <select value={toolbarMode} onChange={e => setToolbarMode(e.target.value as 'default' | 'custom' | 'none')}>
            <option value="default">Default</option>
            <option value="custom">Custom</option>
            <option value="none">None</option>
          </select>
        </label>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
          <input type="checkbox" checked={grouped} onChange={e => setGrouped(e.target.checked)} />
          Column groups
        </label>
        <span style={{ flex: 1 }} />
        <button disabled={dataMode === 'remote'} onClick={updateByOthers} style={demoButton}>
          Update by someone else
        </button>
        <span>
          Conflicts: <b>{Object.keys(conflicts).length}</b> rows
        </span>
        <span>
          Unsaved changes: <b>{pending}</b>
        </span>
        <button disabled={!pending} onClick={() => setEdits({})} style={demoButton}>
          Discard
        </button>
        <button disabled={!pending} onClick={saveEdits} style={{ ...demoButton, background: '#2563eb', color: '#fff', borderColor: '#2563eb' }}>
          Save
        </button>
      </div>

      <EntityDemo locale={locale} buttonStyle={demoButton} onToast={showToast} />

      <ColumnNameDemo locale={locale} />

      {/* Toast */}
      {toastMsg && (
        <div
          style={{
            position: 'fixed',
            bottom: '24px',
            right: '24px',
            padding: '10px 18px',
            borderRadius: '10px',
            background: '#0f172a',
            color: '#fff',
            fontSize: '12px',
            boxShadow: '0 10px 25px rgba(0,0,0,0.3)',
            border: '1px solid #334155',
            zIndex: 1000,
          }}
        >
          {toastMsg}
        </div>
      )}
    </div>
  );
};
