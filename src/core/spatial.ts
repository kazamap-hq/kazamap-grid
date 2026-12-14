import type { FilterFn } from '@tanstack/react-table';
import { BLANK_OPTION } from './distinct';

type Coords = number | Coords[];

const countPositions = (c: Coords | undefined): number => {
  if (!Array.isArray(c)) return 0;
  return typeof c[0] === 'number' ? 1 : c.reduce<number>((n, x) => n + countPositions(x), 0);
};

/** Number of vertices of a GeoJSON geometry. For a summary (`{ type, pts }`), pts */
export const countVertices = (value: unknown): number | undefined => {
  if (!value || typeof value !== 'object') return undefined;
  const v = value as { pts?: number; coordinates?: Coords; geometries?: unknown[] };
  if (typeof v.pts === 'number') return v.pts;
  if (v.coordinates) return countPositions(v.coordinates);
  if (v.geometries) return v.geometries.reduce<number>((n, g) => n + (countVertices(g) ?? 0), 0);
  return undefined;
};

/** Geometry type. For a WKT string, taken from the first word */
export const geometryTypeOf = (value: unknown): string | undefined => {
  if (!value) return undefined;
  if (typeof value === 'string') {
    const m = value.trim().match(/^(?:SRID=\d+;)?\s*([A-Za-z]+)/);
    if (!m) return undefined;
    const t = m[1].toUpperCase();
    const names = ['Point', 'LineString', 'Polygon', 'MultiPoint', 'MultiLineString', 'MultiPolygon', 'GeometryCollection'];
    return names.find(n => n.toUpperCase() === t) ?? m[1];
  }
  return typeof value === 'object' ? (value as { type?: string }).type : undefined;
};

/** Floating filter by geometry type ("Point" also matches MultiPoint; BLANK_OPTION matches rows without a geometry) */
export const geometryTypeFilter: FilterFn<any> = (row, columnId, filterValue) => {
  if (!filterValue) return true;
  const t = geometryTypeOf(row.getValue(columnId));
  if (filterValue === BLANK_OPTION) return !t;
  return t === filterValue || t === `Multi${filterValue}`;
};

export const geometryText = (value: unknown): string => {
  const t = geometryTypeOf(value);
  if (!t) return '';
  const n = countVertices(value);
  return n === undefined ? t : `${t} (${n}v)`;
};
