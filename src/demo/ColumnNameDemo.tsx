import React, { useState } from 'react';
import { KazamapGrid } from '../core/KazamapGrid';
import type { KazamapColumnDef } from '../types';
import type { GridLocale } from '../core/locales';

export interface BridgeRecord {
  bridge_id: string;
  bridge_name: string;
  route_name: string;
  length_ft: number;
  built_year: number | null;
  condition: 'Good' | 'Fair' | 'Poor' | 'Critical';
  inspected_at: string | null;
  manager_office: string;
}

const CREEKS = ['Mill', 'Cedar', 'Bear', 'Willow', 'Elk', 'Fox', 'Pine', 'Stony', 'Clear', 'Spring'];
const ROUTES = ['County Road 101', 'State Route 317', 'County Road 23', 'US Route 246', 'State Route 412'];
const OFFICES = ['District 1 Office', 'District 2 Office', 'District 3 Office', 'Road Maintenance Division'];

/** Rows are derived from the index, so the same index always gives the same row */
const createBridges = (count: number): BridgeRecord[] =>
  Array.from({ length: count }, (_, i) => ({
    bridge_id: `br${String(i + 1).padStart(4, '0')}`,
    bridge_name: `${['New', 'Upper', 'Middle', 'Lower', 'East'][(i * 3) % 5]} ${CREEKS[i % 10]} Creek Bridge No. ${Math.floor(i / 10) + 1}`,
    route_name: ROUTES[(i * 7) % ROUTES.length],
    length_ft: Math.round((8 + ((i * 37) % 420) / 10) * 3.28084),
    built_year: i % 17 === 5 ? null : 1958 + ((i * 13) % 62),
    condition: i % 23 === 9 ? 'Critical' : i % 7 === 2 ? 'Poor' : i % 3 === 0 ? 'Fair' : 'Good',
    inspected_at: i % 11 === 6 ? null : `202${4 + (i % 3)}-${String((i % 12) + 1).padStart(2, '0')}-${String((i % 27) + 1).padStart(2, '0')}`,
    manager_office: OFFICES[(i * 5) % OFFICES.length],
  }));

/** The column name (the database column) is shown as a sub-label (headerSubLabel) under the header */
const idColumn: KazamapColumnDef<BridgeRecord> = { accessorKey: 'bridge_id', header: 'Bridge ID', headerSubLabel: 'bridge_id', size: 110, pinned: 'left' };

const basicColumns: KazamapColumnDef<BridgeRecord>[] = [
  { accessorKey: 'bridge_name', header: 'Bridge name', headerSubLabel: 'bridge_name', size: 200, floatingFilter: { operator: 'contains' } },
  { accessorKey: 'route_name', header: 'Route', headerSubLabel: 'route_name', size: 170, floatingFilter: { distinct: true } },
  { accessorKey: 'length_ft', header: 'Length (ft)', headerSubLabel: 'length_ft', dataType: 'number', size: 110 },
  { accessorKey: 'built_year', header: 'Year built', headerSubLabel: 'built_year', dataType: 'number', size: 100 },
];

const inspectionColumns: KazamapColumnDef<BridgeRecord>[] = [
  {
    accessorKey: 'condition',
    header: 'Condition',
    headerSubLabel: 'condition',
    dataType: 'badge',
    size: 100,
    options: ['Good', 'Fair', 'Poor', 'Critical'],
    colors: { Good: '#10b981', Fair: '#2563eb', Poor: '#f59e0b', Critical: '#ef4444' },
    floatingFilter: { distinct: true },
  },
  { accessorKey: 'inspected_at', header: 'Inspected', headerSubLabel: 'inspected_at', dataType: 'date', size: 130 },
  { accessorKey: 'manager_office', header: 'Managing office', headerSubLabel: 'manager_office', size: 160, floatingFilter: { distinct: true } },
];

const columns: KazamapColumnDef<BridgeRecord>[] = [idColumn, ...basicColumns, ...inspectionColumns];

// With two-row headers (column groups), the sub-label goes on the lower row (leaf columns)
const groupedColumns: KazamapColumnDef<BridgeRecord>[] = [
  idColumn,
  { id: 'basic', header: 'Basic info', columns: basicColumns },
  { id: 'inspection', header: 'Inspection', columns: inspectionColumns },
];

const withoutSubLabel = (cols: KazamapColumnDef<BridgeRecord>[]): KazamapColumnDef<BridgeRecord>[] =>
  cols.map(
    ({ headerSubLabel, ...col }) =>
      ('columns' in col && col.columns ? { ...col, columns: withoutSubLabel(col.columns as KazamapColumnDef<BridgeRecord>[]) } : col) as KazamapColumnDef<BridgeRecord>,
  );

// The grid rebuilds its columns whenever the column definitions change, so they are created once outside the component
const COLUMNS = {
  plain: { on: columns, off: withoutSubLabel(columns) },
  grouped: { on: groupedColumns, off: withoutSubLabel(groupedColumns) },
};

export const ColumnNameDemo: React.FC<{ locale: GridLocale }> = ({ locale }) => {
  const [bridges] = useState(() => createBridges(200));
  const [showSubLabel, setShowSubLabel] = useState(true);
  const [grouped, setGrouped] = useState(true);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <h2 style={{ fontSize: '15px', fontWeight: 800 }}>Headers and column names (a small sub-label under the header)</h2>

      <div style={{ height: '360px', width: '100%' }}>
        <KazamapGrid data={bridges} columns={COLUMNS[grouped ? 'grouped' : 'plain'][showSubLabel ? 'on' : 'off']} getRowId={row => row.bridge_id} locale={locale} />
      </div>

      <div style={{ fontSize: '12px', color: 'var(--kz-grid-text-muted)', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 20px' }}>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
          <input type="checkbox" checked={showSubLabel} onChange={e => setShowSubLabel(e.target.checked)} />
          Show column names (headerSubLabel)
        </label>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
          <input type="checkbox" checked={grouped} onChange={e => setGrouped(e.target.checked)} />
          Column groups (two-row headers)
        </label>
        <span>Click a column name to copy it</span>
      </div>
    </div>
  );
};
