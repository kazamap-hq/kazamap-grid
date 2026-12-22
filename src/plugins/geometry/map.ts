import { useEffect, useState, type RefObject } from 'react';
import { Map as MapLibreMap, type LngLatBoundsLike, type StyleSpecification } from 'maplibre-gl';
import type { Feature, FeatureCollection, Geometry } from 'geojson';
import type { GeoJsonInput } from '@kazamap/react-maplibre-draw';
import type { ColumnValue } from '../../types';

/**
 * Background when mapStyle is not given: OpenStreetMap raster tiles, darkened.
 * Inverts by swapping the brightness min and max, rotates the hue back 180° (the inversion shifted it) and lowers saturation
 */
export const DEFAULT_MAP_STYLE: StyleSpecification = {
  version: 8,
  sources: {
    osm: {
      type: 'raster',
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      maxzoom: 19,
      attribution: '© OpenStreetMap contributors',
    },
  },
  layers: [
    { id: 'background', type: 'background', paint: { 'background-color': '#0f1218' } },
    {
      id: 'osm',
      type: 'raster',
      source: 'osm',
      paint: { 'raster-brightness-min': 1, 'raster-brightness-max': 0.08, 'raster-hue-rotate': 180, 'raster-saturation': -0.6, 'raster-contrast': -0.1 },
    },
  ],
};

export interface MapView {
  center: [number, number];
  zoom: number;
}

const GEOMETRY_TYPES = ['Point', 'LineString', 'Polygon', 'MultiPoint', 'MultiLineString', 'MultiPolygon', 'GeometryCollection'];

export const isGeoJsonGeometry = (v: unknown): v is Geometry => {
  if (!v || typeof v !== 'object') return false;
  const g = v as { type?: unknown; coordinates?: unknown; geometries?: unknown };
  if (!GEOMETRY_TYPES.includes(g.type as string)) return false;
  return g.type === 'GeometryCollection' ? Array.isArray(g.geometries) : Array.isArray(g.coordinates);
};

/**
 * Cell value → GeoJSON Geometry. Uses parse (the parseGeometry option) when given, otherwise only checks whether it is GeoJSON.
 * Unreadable values (parse returns null or throws, or returns something that is not a Geometry) give null
 */
export const readGeometry = (value: unknown, parse?: (value: unknown) => Geometry | null): Geometry | null => {
  if (value === null || value === undefined) return null;
  if (!parse) return isGeoJsonGeometry(value) ? value : null;
  try {
    const g = parse(value);
    return isGeoJsonGeometry(g) ? g : null;
  } catch {
    return null;
  }
};

const eachPosition = (g: Geometry, fn: (p: number[]) => void) => {
  if (g.type === 'GeometryCollection') return g.geometries.forEach(x => eachPosition(x, fn));
  const walk = (c: unknown): void => {
    if (!Array.isArray(c)) return;
    if (typeof c[0] === 'number') fn(c as number[]);
    else c.forEach(walk);
  };
  walk(g.coordinates);
};

export const bboxOf = (g: Geometry | null): LngLatBoundsLike | null => {
  if (!g) return null;
  let [w, s, e, n] = [Infinity, Infinity, -Infinity, -Infinity];
  eachPosition(g, ([x, y]) => {
    w = Math.min(w, x);
    s = Math.min(s, y);
    e = Math.max(e, x);
    n = Math.max(n, y);
  });
  return Number.isFinite(w) ? [w, s, e, n] : null;
};

/** Creates the map and returns it once the style has loaded. geometry sets the initial extent (later changes are not followed) */
export function useMapInstance(
  container: RefObject<HTMLDivElement | null>,
  style: StyleSpecification | string,
  geometry: Geometry | null,
  fallbackView: MapView,
): MapLibreMap | null {
  const [map, setMap] = useState<MapLibreMap | null>(null);
  useEffect(() => {
    if (!container.current) return;
    const bounds = bboxOf(geometry);
    const m = new MapLibreMap({
      container: container.current,
      style,
      attributionControl: { compact: true },
      ...(bounds ? { bounds, fitBoundsOptions: { padding: 40, maxZoom: 17 } } : fallbackView),
    });
    // Not load: it also waits for the basemap's tiles, and on a slow connection nothing could be seen or edited until then
    m.once('style.load', () => setMap(m));
    return () => {
      setMap(null);
      m.remove();
    };
  }, [style]); // eslint-disable-line react-hooks/exhaustive-deps -- the extent is set only on creation
  return map;
}

// ---- Passing values to and from react-maplibre-draw ----
// A single Geometry is passed as a Feature (a Geometry would come back as a Feature anyway, so keep the shape the same).
// With no value, start with an empty FeatureCollection and switch to a single Feature once the first shape is drawn (shapes drawn after that become parts of it)

export const toDrawValue = (g: Geometry | null): GeoJsonInput => (g ? { type: 'Feature', properties: {}, geometry: g } : { type: 'FeatureCollection', features: [] });

export const normalizeDrawValue = (v: GeoJsonInput): GeoJsonInput =>
  v.type === 'FeatureCollection' && v.features.length === 1 ? { type: 'Feature', properties: {}, geometry: v.features[0].geometry } : v;

/** Draw value → cell value. null means no shape, undefined means it cannot be combined into one geometry */
export const fromDrawValue = (v: GeoJsonInput): Geometry | null | undefined => {
  if (v.type === 'Feature') return v.geometry ?? null;
  if (v.type === 'FeatureCollection') return v.features.length === 0 ? null : v.features.length === 1 ? (v.features[0].geometry ?? null) : undefined;
  return v;
};

/**
 * Shapes of the other rows in the same column (shown in the base as snap targets; the row being edited is left out).
 * Up to limit, in row order. truncated when there are more shapes after that (the remaining rows are not read)
 */
export const baseOf = (
  values: ColumnValue[],
  exceptRowId: string,
  parse?: (value: unknown) => Geometry | null,
  limit = Infinity,
): { base: FeatureCollection; truncated: boolean } => {
  const features: Feature[] = [];
  for (const { rowId, value } of values) {
    if (rowId === exceptRowId) continue;
    const geometry = readGeometry(value, parse);
    if (!geometry) continue;
    if (features.length >= limit) return { base: { type: 'FeatureCollection', features }, truncated: true };
    features.push({ type: 'Feature', id: rowId, properties: { rowId }, geometry });
  }
  return { base: { type: 'FeatureCollection', features }, truncated: false };
};

/** Preview display layers (fill, line, point) */
export const addPreviewLayers = (map: MapLibreMap, geometry: Geometry, color: string) => {
  map.addSource('kz-preview', { type: 'geojson', data: geometry });
  const is = (...types: string[]) => ['match', ['geometry-type'], types, true, false] as any;
  map.addLayer({ id: 'kz-preview-fill', type: 'fill', source: 'kz-preview', filter: is('Polygon', 'MultiPolygon'), paint: { 'fill-color': color, 'fill-opacity': 0.2 } });
  map.addLayer({
    id: 'kz-preview-line',
    type: 'line',
    source: 'kz-preview',
    filter: is('Polygon', 'MultiPolygon', 'LineString', 'MultiLineString'),
    paint: { 'line-color': color, 'line-width': 2 },
  });
  map.addLayer({
    id: 'kz-preview-point',
    type: 'circle',
    source: 'kz-preview',
    filter: is('Point', 'MultiPoint'),
    paint: { 'circle-color': color, 'circle-radius': 6, 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2 },
  });
};
