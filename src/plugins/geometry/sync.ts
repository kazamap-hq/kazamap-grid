import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { CenterZoomBearing, Map as MapLibreMap, MapMouseEvent } from 'maplibre-gl';
import type { GeometryFocusEvent, GridApi } from '../../types';
import type { Geometry } from 'geojson';
import { bboxOf, readGeometry } from './map';

export interface SpatialGridSyncOptions<TData> {
  /** The maplibre Map. Can be null before it is created (nothing is done to the map until then) */
  map: MapLibreMap | null | undefined;
  /**
   * The source to set feature-state (hover, selected) on. Feature ids must equal row ids
   * (for a GeoJSON source, add promoteId: featureIdKey). The style's paint should read ['feature-state', 'hover'] and so on
   */
  sourceId: string;
  /** Layer name (source-layer) for a vector tile source */
  sourceLayer?: string;
  /** Property used as the row id (becomes the grid's getRowId). Map features are matched to rows by id, or by the property of the same name */
  featureIdKey: keyof TData & string;
  /** Layers that pick up hover and click (default: all layers using sourceId (and sourceLayer)) */
  layerIds?: string[];
  /** Selected row ids (controlled). When omitted, the hook holds them */
  selectedRowIds?: string[];
  /** Called when the selection changes (whether selected in the grid or on the map) */
  onSelectionChange?: (ids: string[]) => void;
  /**
   * Select a feature when it is clicked on the map (default: true). Cmd / Ctrl + click adds or removes, a click on empty space clears all.
   * Shift + click is taken by MapLibre's boxZoom and does not arrive (disable the map's boxZoom to add or remove with Shift too)
   */
  selectOnClick?: boolean;
  /** Scroll the grid to the row when its feature is clicked on the map (default: true). Rows not loaded by dataSource are reached when getRowIndex is given */
  scrollOnClick?: boolean;
  /** Converts a cell value to a GeoJSON Geometry (the same as parseGeometry of geometryPlugin(); used by focusGeometry to read values such as WKT) */
  parseGeometry?: (value: unknown) => Geometry | null;
  /** The grid's apiRef (when also using refresh and others). When omitted, the hook creates one */
  apiRef?: RefObject<GridApi | null>;
  /** Padding of the first BBox zoom (default: 40) */
  fitPadding?: number;
  /** Max zoom of the first BBox zoom (default: 17; geometries without extent, such as points, stop here) */
  fitMaxZoom?: number;
  /** Zoom levels added by the second and third BBox zoom (default: 2; stops at the map's maxZoom) */
  zoomStep?: number;
}

/** What to pass as <KazamapGrid {...gridProps} /> */
export interface SpatialGridProps<TData> {
  getRowId: (row: TData) => string;
  hoveredRowId: string | null;
  onRowHover: (row: TData | null, rowId: string | null) => void;
  selectedRowIds: string[];
  onSelectionChange: (rows: TData[], ids: string[]) => void;
  onGeometryFocus: (e: GeometryFocusEvent<TData>) => void;
  apiRef: RefObject<GridApi | null>;
}

export interface SpatialGridSyncResult<TData> {
  gridProps: SpatialGridProps<TData>;
  /** Row id hovered in the grid or on the map */
  hoveredRowId: string | null;
  selectedRowIds: string[];
  /** Changes the selection (when controlled, only calls onSelectionChange) */
  setSelectedRowIds: (ids: string[]) => void;
  /**
   * Moves the map to the geometry's extent (BBox zoom). Repeated calls with the same key zoom in 3 steps, and the 4th returns to the first extent.
   * A different key or moving the map by hand starts over. Does nothing unless it is a GeoJSON Geometry (readable by parseGeometry)
   */
  focusGeometry: (geometry: unknown, key?: string) => void;
}

/** The first call fits the extent (step 1), the 2nd and 3rd zoom in. The 4th returns to step 1 */
const FOCUS_STEPS = 3;

interface FocusState {
  key: string;
  step: number;
  /** The first extent (the 2nd and 3rd zoom in keeping its center) */
  camera: CenterZoomBearing;
}

/**
 * Connects the grid and a maplibre map.
 * Row hover ↔ feature hover, row selection ↔ selected (both feature-state), click on the map → select and scroll to the row,
 * "Zoom the map to this shape" on a geometry cell → BBox zoom
 */
export function useSpatialGridSync<TData>(options: SpatialGridSyncOptions<TData>): SpatialGridSyncResult<TData> {
  const { map, featureIdKey } = options;
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const ownApiRef = useRef<GridApi | null>(null);
  const apiRef = options.apiRef ?? ownApiRef;
  const apiRefRef = useRef(apiRef);
  apiRefRef.current = apiRef;

  const [hoveredRowId, setHoveredRowId] = useState<string | null>(null);
  const [innerSelection, setInnerSelection] = useState<string[]>([]);
  const selectedRowIds = options.selectedRowIds ?? innerSelection;
  const selectedRef = useRef(selectedRowIds);
  selectedRef.current = selectedRowIds;

  const setSelectedRowIds = useCallback((ids: string[]) => {
    if (optionsRef.current.selectedRowIds === undefined) setInnerSelection(ids);
    optionsRef.current.onSelectionChange?.(ids);
  }, []);

  // ---- feature-state ----
  // The state already applied to the map. Only the difference from the current state is written to the map
  const applied = useRef<{ hover: string | null; selected: Set<string> }>({ hover: null, selected: new Set() });
  const hoveredRef = useRef(hoveredRowId);
  hoveredRef.current = hoveredRowId;

  const syncFeatureState = useCallback(() => {
    const { map, sourceId, sourceLayer } = optionsRef.current;
    // When the source does not exist yet (style loading), apply when the source is added (sourcedata)
    if (!map || !map.getSource(sourceId)) return;
    const set = (id: string, state: Record<string, boolean>) => {
      try {
        map.setFeatureState({ source: sourceId, sourceLayer, id }, state);
      } catch {
        // Style loading
      }
    };
    const a = applied.current;
    const hover = hoveredRef.current;
    if (a.hover !== hover) {
      if (a.hover !== null) set(a.hover, { hover: false });
      if (hover !== null) set(hover, { hover: true });
      a.hover = hover;
    }
    const next = new Set(selectedRef.current);
    for (const id of a.selected) if (!next.has(id)) set(id, { selected: false });
    for (const id of next) if (!a.selected.has(id)) set(id, { selected: true });
    a.selected = next;
  }, []);

  useEffect(syncFeatureState, [map, hoveredRowId, selectedRowIds, syncFeatureState]);

  // ---- BBox zoom ----
  const focusRef = useRef<FocusState | null>(null);
  const focusGeometry = useCallback((geometry: unknown, key = '') => {
    const { map, fitPadding = 40, fitMaxZoom = 17, zoomStep = 2, parseGeometry } = optionsRef.current;
    const shape = readGeometry(geometry, parseGeometry);
    if (!map || !shape) return;
    const prev = focusRef.current;
    const step = prev && prev.key === key ? (prev.step + 1) % FOCUS_STEPS : 0;
    if (step === 0 || !prev) {
      const bounds = bboxOf(shape);
      const camera = bounds && map.cameraForBounds(bounds, { padding: fitPadding, maxZoom: Math.min(fitMaxZoom, map.getMaxZoom()) });
      // The extent cannot be fitted when the map is smaller than the padding
      if (!camera) return;
      focusRef.current = { key, step: 0, camera };
      map.flyTo({ ...camera });
      return;
    }
    focusRef.current = { ...prev, step };
    map.easeTo({ center: prev.camera.center, zoom: Math.min(map.getMaxZoom(), (prev.camera.zoom ?? map.getZoom()) + step * zoomStep) });
  }, []);

  // ---- Map events ----
  useEffect(() => {
    if (!map) return;
    const canvas = map.getCanvas();
    let mapHover: string | null = null;

    const layers = () => {
      const { sourceId, sourceLayer, layerIds } = optionsRef.current;
      const ids =
        layerIds ??
        map.getLayersOrder().filter(id => {
          const layer = map.getLayer(id);
          return layer?.source === sourceId && (!sourceLayer || layer.sourceLayer === sourceLayer);
        });
      return ids.filter(id => map.getLayer(id));
    };
    const rowIdAt = (e: MapMouseEvent): string | null => {
      const ids = layers();
      if (!ids.length) return null;
      const feature = map.queryRenderedFeatures(e.point, { layers: ids })[0];
      const id = feature?.id ?? feature?.properties?.[optionsRef.current.featureIdKey];
      return id === undefined || id === null ? null : String(id);
    };
    const setMapHover = (id: string | null) => {
      if (id === mapHover) return;
      // Change the map cursor only when entering or leaving a picked feature (do not override other interactions' cursors)
      if (id === null || mapHover === null) canvas.style.cursor = id === null ? '' : 'pointer';
      mapHover = id;
      setHoveredRowId(id);
    };

    const onMove = (e: MapMouseEvent) => setMapHover(rowIdAt(e));
    const onOut = () => setMapHover(null);
    const onClick = (e: MapMouseEvent) => {
      const { selectOnClick = true, scrollOnClick = true } = optionsRef.current;
      const id = rowIdAt(e);
      if (selectOnClick) {
        const { shiftKey, metaKey, ctrlKey } = e.originalEvent;
        const current = selectedRef.current;
        if (shiftKey || metaKey || ctrlKey) {
          if (id !== null) setSelectedRowIds(current.includes(id) ? current.filter(x => x !== id) : [...current, id]);
        } else if (id !== null) setSelectedRowIds([id]);
        else if (current.length) setSelectedRowIds([]);
      }
      // Also jumps to rows not loaded by dataSource (when getRowIndex is given). Failures belong to the dataSource, so nothing is done here
      if (id !== null && scrollOnClick) apiRefRef.current.current?.locateRow(id).catch(() => {});
    };
    // Moving the map by hand restarts the BBox zoom (flyTo and easeTo have no originalEvent)
    const onMoveStart = (e: { originalEvent?: unknown }) => {
      if (e.originalEvent) focusRef.current = null;
    };
    // Reloading the style clears feature-state, so reapply when the source is added
    const onSourceData = (e: { sourceId?: string; sourceDataType?: string }) => {
      if (e.sourceId !== optionsRef.current.sourceId || e.sourceDataType !== 'metadata') return;
      applied.current = { hover: null, selected: new Set() };
      syncFeatureState();
    };

    map.on('mousemove', onMove);
    map.on('mouseout', onOut);
    map.on('click', onClick);
    map.on('movestart', onMoveStart);
    map.on('sourcedata', onSourceData);
    return () => {
      map.off('mousemove', onMove);
      map.off('mouseout', onOut);
      map.off('click', onClick);
      map.off('movestart', onMoveStart);
      map.off('sourcedata', onSourceData);
      if (mapHover !== null) canvas.style.cursor = '';
      // Apply to the next map from the start
      applied.current = { hover: null, selected: new Set() };
      focusRef.current = null;
    };
  }, [map, setSelectedRowIds, syncFeatureState]);

  const getRowId = useCallback((row: TData) => String(row[featureIdKey]), [featureIdKey]);
  const onRowHover = useCallback((_row: TData | null, rowId: string | null) => setHoveredRowId(rowId), []);
  const onSelectionChange = useCallback((_rows: TData[], ids: string[]) => setSelectedRowIds(ids), [setSelectedRowIds]);
  const onGeometryFocus = useCallback((e: GeometryFocusEvent<TData>) => focusGeometry(e.value, `${e.rowId}\u0000${e.columnId}`), [focusGeometry]);

  return {
    gridProps: { getRowId, hoveredRowId, onRowHover, selectedRowIds, onSelectionChange, onGeometryFocus, apiRef },
    hoveredRowId,
    selectedRowIds,
    setSelectedRowIds,
    focusGeometry,
  };
}
