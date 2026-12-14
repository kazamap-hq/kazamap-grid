import React, { useMemo, useState } from 'react';
import { KazamapGrid } from '../core/KazamapGrid';
import type { Geometry } from 'geojson';
import { geometryPlugin } from '../plugins/geometry';
import type { EditBuffer, GridMode, KazamapColumnDef } from '../types';

// Grid for rendering benchmarks (open with `?perf`; rows and columns via `?perf&rows=10000&cols=30&mode=data`). Driven by window.kzPerf in perf.ts
// `&geom=geojson` / `&geom=wkt` adds a geometry column (small squares) right of ID (wkt goes through parseGeometry)

type PerfRow = Record<string, unknown> & { id: string };

const KINDS = ['string', 'number', 'badge', 'date', 'boolean', 'list'] as const;
const WORDS = ['Park', 'Elementary School', 'Auditorium', 'Community Center', 'Plaza', 'Middle School', 'Gym', 'Meeting Hall'];
const STATUSES = ['active', 'standby', 'closed'];
const TAGS = ['Indoor', 'Outdoor', 'AED', 'Water', 'Supplies', 'Pets OK'];

const valueOf = (kind: (typeof KINDS)[number], r: number, c: number): unknown => {
  const n = (r * 31 + c * 17) % 997;
  switch (kind) {
    case 'string':
      return `${WORDS[n % WORDS.length]} ${r}-${c}`;
    case 'number':
      return n * 10;
    case 'badge':
      return STATUSES[n % STATUSES.length];
    case 'date':
      return `2026-${String(1 + (n % 12)).padStart(2, '0')}-${String(1 + (n % 28)).padStart(2, '0')}`;
    case 'boolean':
      return n % 5 === 0 ? null : n % 2 === 0;
    case 'list':
      return TAGS.filter((_, t) => (n + t) % 3 === 0);
  }
};

const createColumns = (count: number): KazamapColumnDef<PerfRow>[] => [
  { accessorKey: 'id', header: 'ID', dataType: 'string', size: 100, pinned: 'left', floatingFilter: { operator: 'contains' } },
  ...Array.from({ length: count - 1 }, (_, i): KazamapColumnDef<PerfRow> => {
    const kind = KINDS[i % KINDS.length];
    return {
      accessorKey: `c${i}`,
      header: `${kind} ${i}`,
      dataType: kind,
      size: kind === 'list' ? 200 : 130,
      editable: true,
      nullable: true,
      ...(kind === 'string' && { floatingFilter: { operator: 'contains' as const } }),
      ...(kind === 'badge' && { options: STATUSES }),
    };
  }),
];

const createRows = (rowCount: number, columnCount: number): PerfRow[] =>
  Array.from({ length: rowCount }, (_, r) => {
    const row: PerfRow = { id: `r${String(r).padStart(6, '0')}` };
    for (let i = 0; i < columnCount - 1; i++) row[`c${i}`] = valueOf(KINDS[i % KINDS.length], r, i);
    return row;
  });

const getRowId = (row: PerfRow) => row.id;

type GeomFormat = 'geojson' | 'wkt';

/** 0.001-degree squares laid out around San Francisco */
const squareOf = (r: number): number[][] => {
  const x = -122.9 + (r % 400) * 0.002;
  const y = 37.5 + Math.floor(r / 400) * 0.002;
  return [
    [x, y],
    [x + 0.001, y],
    [x + 0.001, y + 0.001],
    [x, y + 0.001],
    [x, y],
  ];
};
const geomOf = (r: number, format: GeomFormat): unknown => {
  const ring = squareOf(r);
  return format === 'wkt' ? `POLYGON((${ring.map(p => p.join(' ')).join(', ')}))` : { type: 'Polygon', coordinates: [ring] };
};
// Minimal WKT for benchmarks (POLYGON exterior ring only)
const parseWkt = (v: unknown): Geometry | null => {
  const m = typeof v === 'string' ? v.match(/^POLYGON\(\((.*)\)\)$/i) : null;
  return m ? { type: 'Polygon', coordinates: [m[1].split(',').map(p => p.trim().split(' ').map(Number))] } : null;
};
const formatWkt = (g: Geometry | null): unknown => (g?.type === 'Polygon' ? `POLYGON((${g.coordinates[0].map(p => p.join(' ')).join(', ')}))` : g);

export const PerfDemo: React.FC = () => {
  const params = new URLSearchParams(location.search);
  const rowCount = Number(params.get('rows') ?? 10000);
  const columnCount = Number(params.get('cols') ?? 30);
  const mode = (params.get('mode') ?? 'data') as GridMode;
  const geom = params.get('geom') as GeomFormat | null;
  const columns = useMemo(() => {
    const cols = createColumns(columnCount);
    if (geom) cols.splice(1, 0, { accessorKey: 'geom', header: 'geometry', dataType: 'geometry', size: 160, editable: true, nullable: true });
    return cols;
  }, [columnCount, geom]);
  const [rows] = useState(() => {
    const created = createRows(rowCount, columnCount);
    if (geom)
      created.forEach((row, r) => {
        row.geom = geomOf(r, geom);
      });
    return created;
  });
  const plugins = useMemo(() => (geom ? [geometryPlugin(geom === 'wkt' ? { parseGeometry: parseWkt, formatGeometry: formatWkt } : {})] : undefined), [geom]);
  const [edits, setEdits] = useState<EditBuffer>({});
  const [hoveredRowId, setHoveredRowId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <div style={{ fontSize: '12px' }}>
        {rowCount} rows × {columnCount} columns ({mode}) · Hover: {hoveredRowId ?? 'none'} · Selected: {selectedIds.length} · Unsaved: {Object.keys(edits).length} rows
      </div>
      <div style={{ height: '620px', width: '100%' }}>
        <KazamapGrid
          mode={mode}
          data={rows}
          columns={columns}
          plugins={plugins}
          getRowId={getRowId}
          density="compact"
          edits={edits}
          onEditsChange={setEdits}
          hoveredRowId={hoveredRowId}
          onRowHover={(_row, rowId) => setHoveredRowId(rowId)}
          rowSelection="multiple"
          selectedRowIds={selectedIds}
          onSelectionChange={(_rows, ids) => setSelectedIds(ids)}
          enableFloatingFilter={true}
          enableColumnsToolPanel={true}
          virtualized={true}
        />
      </div>
    </div>
  );
};
