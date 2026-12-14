import type { Geometry } from 'geojson';
import type { EditBuffer } from '../types';
import type { FakeTable } from './fake_server';
import type { ShelterRecord } from './App';

// One million rows for the dataSource demo. Rows are not stored; values are derived from the row index (only saved edits are kept in overrides)

export const MILLION = 1_000_000;

const NEIGHBORHOODS = [
  'Bayview',
  'Bernal Heights',
  'Castro',
  'Chinatown',
  'Civic Center',
  'Dogpatch',
  'Excelsior',
  'Financial District',
  'Glen Park',
  'Haight-Ashbury',
  'Hayes Valley',
  'Marina',
  'Mission',
  'Nob Hill',
  'Noe Valley',
  'North Beach',
  'Outer Richmond',
  'Outer Sunset',
  'Pacific Heights',
  'Potrero Hill',
  'Russian Hill',
  'SoMa',
  'Visitacion Valley',
  null,
];
const KINDS = ['Park', 'Elementary School Gym', 'Middle School', 'Community Center', 'Recreation Center', 'Plaza', 'Library'];
const CATEGORIES: ShelterRecord['category'][] = ['Evacuation Area', 'Temporary Shelter', 'Emergency Hub', 'First Aid', null];
const STATUSES: ShelterRecord['status'][] = ['active', 'active', 'active', 'standby', 'closed', null];
const TAG_SETS: (string[] | null)[] = [
  ['Indoor'],
  ['Outdoor', 'Water'],
  ['Indoor', 'AED'],
  ['Outdoor', 'Pets OK'],
  [],
  null,
  ['Indoor', 'AED', 'Accessible'],
  ['Outdoor', 'Helipad', 'Supplies'],
];
const NOTES = ['Needs inspection', null, 'Locked at night', '', 'Parking available'];

/** Pseudo-random number (0 to 1) determined by the row index */
const rand = (i: number, salt: number) => {
  let x = (i + 1) * 374761393 + salt * 668265263;
  x = (x ^ (x >>> 13)) * 1274126177;
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
};

const pick = <T>(list: T[], i: number, salt: number) => list[Math.floor(rand(i, salt) * list.length)];

const uidOf = (i: number) => `m${String(i).padStart(7, '0')}`;

const baseValueOf = (i: number, columnId: string): unknown => {
  switch (columnId) {
    case 'kz_uid':
      return uidOf(i);
    case 'name': {
      const neighborhood = pick(NEIGHBORHOODS, i, 1);
      return rand(i, 9) < 0.01 ? null : `${neighborhood ? `${neighborhood} ` : ''}${pick(KINDS, i, 2)} No. ${(i % 97) + 1} (${i})`;
    }
    case 'category':
      return pick(CATEGORIES, i, 3);
    case 'capacity':
      return rand(i, 4) < 0.02 ? null : Math.floor(rand(i, 5) * 5000) * 10;
    case 'geom':
      return rand(i, 6) < 0.03 ? null : ({ type: 'Point', coordinates: [-122.51 + rand(i, 7) * 0.15, 37.71 + rand(i, 8) * 0.1] } satisfies Geometry);
    case 'status':
      return pick(STATUSES, i, 10);
    case 'neighborhood':
      return pick(NEIGHBORHOODS, i, 1);
    case 'tags':
      return pick(TAG_SETS, i, 11);
    case 'updated_at':
      return rand(i, 12) < 0.02 ? null : `2026-${String(1 + Math.floor(rand(i, 13) * 10)).padStart(2, '0')}-${String(1 + Math.floor(rand(i, 14) * 28)).padStart(2, '0')}`;
    case 'has_power':
      return pick([true, false, null], i, 15);
    case 'note':
      return pick(NOTES, i, 16);
  }
  return undefined;
};

const COLUMN_IDS = ['kz_uid', 'name', 'category', 'capacity', 'geom', 'status', 'neighborhood', 'tags', 'updated_at', 'has_power', 'note'] as const;

/** One million rows with saved edits (row index → column id → value) layered on top. Each save creates a new table (so the grid reloads) */
export interface MillionTable extends FakeTable<ShelterRecord> {
  save: (edits: EditBuffer) => MillionTable;
}

export const createMillionTable = (overrides: Map<number, Record<string, unknown>> = new Map()): MillionTable => {
  const valueOf = (i: number, columnId: string) => {
    const o = overrides.get(i);
    return o && columnId in o ? o[columnId] : baseValueOf(i, columnId);
  };
  return {
    count: MILLION,
    valueOf,
    indexOfId: rowId => {
      const i = /^m\d{7}$/.test(rowId) ? Number(rowId.slice(1)) : -1;
      return i < MILLION ? i : -1;
    },
    rowAt: i => Object.fromEntries(COLUMN_IDS.map(id => [id, valueOf(i, id)])) as unknown as ShelterRecord,
    save: edits => {
      const next = new Map(overrides);
      for (const [rowId, cells] of Object.entries(edits)) {
        const i = Number(rowId.slice(1));
        next.set(i, { ...next.get(i), ...Object.fromEntries(Object.entries(cells).map(([col, e]) => [col, e.value])) });
      }
      return createMillionTable(next);
    },
  };
};
