import { useEffect, useRef, useState } from 'react';
import { Map as MapLibreMap, type GeoJSONSource } from 'maplibre-gl';
import type { FeatureCollection } from 'geojson';
import { DEFAULT_MAP_STYLE } from '../plugins/geometry';
import type { ShelterRecord } from './App';

export const SHELTER_SOURCE = 'shelters';

const toFeatures = (records: ShelterRecord[]): FeatureCollection => ({
  type: 'FeatureCollection',
  features: records.flatMap(r => (r.geom ? [{ type: 'Feature' as const, properties: { kz_uid: r.kz_uid, name: r.name }, geometry: r.geom }] : [])),
});

// Color and width follow the feature-state (hover, selected) set by useSpatialGridSync
const hover = (on: unknown, off: unknown) => ['case', ['boolean', ['feature-state', 'hover'], false], on, off] as any;
const selected = (on: unknown, off: unknown) => ['case', ['boolean', ['feature-state', 'selected'], false], on, off] as any;
const is = (...types: string[]) => ['match', ['geometry-type'], types, true, false] as any;

/** Shelter map (demo). Passes the map to onMap once it is created */
export function ShelterMap({ records, onMap }: { records: ShelterRecord[]; onMap: (map: MapLibreMap | null) => void }) {
  const container = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MapLibreMap | null>(null);
  const onMapRef = useRef(onMap);
  onMapRef.current = onMap;

  useEffect(() => {
    const m = new MapLibreMap({ container: container.current!, style: DEFAULT_MAP_STYLE, center: [-122.43, 37.772], zoom: 11.2, attributionControl: { compact: true } });
    // load waits for the tiles, so add the layers as soon as the style is loaded
    m.once('style.load', () => {
      // Feature id is the row id (kz_uid)
      m.addSource(SHELTER_SOURCE, { type: 'geojson', data: toFeatures([]), promoteId: 'kz_uid' });
      m.addLayer({
        id: 'shelters-fill',
        type: 'fill',
        source: SHELTER_SOURCE,
        filter: is('Polygon', 'MultiPolygon'),
        paint: { 'fill-color': selected('#f59e0b', '#2563eb'), 'fill-opacity': hover(0.5, 0.2) },
      });
      m.addLayer({
        id: 'shelters-line',
        type: 'line',
        source: SHELTER_SOURCE,
        filter: is('Polygon', 'MultiPolygon', 'LineString', 'MultiLineString'),
        paint: { 'line-color': selected('#d97706', '#2563eb'), 'line-width': hover(4, 2) },
      });
      m.addLayer({
        id: 'shelters-point',
        type: 'circle',
        source: SHELTER_SOURCE,
        filter: is('Point', 'MultiPoint'),
        paint: { 'circle-color': selected('#f59e0b', '#2563eb'), 'circle-radius': hover(9, 6), 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2 },
      });
      setMap(m);
      onMapRef.current(m);
    });
    return () => {
      setMap(null);
      onMapRef.current(null);
      m.remove();
    };
  }, []);

  // Show shapes with pending edits applied (feature-state is keyed by id, so it survives setData)
  useEffect(() => {
    (map?.getSource(SHELTER_SOURCE) as GeoJSONSource | undefined)?.setData(toFeatures(records));
  }, [map, records]);

  return <div ref={container} style={{ height: '100%', width: '100%', borderRadius: '8px', overflow: 'hidden', border: '1px solid var(--kz-grid-border, #cbd5e1)' }} />;
}
