import type { StyleSpecification } from 'maplibre-gl';
import type { Geometry } from 'geojson';
import type { DrawLocale, DrawTheme, DrawTool } from '@kazamap/react-maplibre-draw';
import type { MapView } from './map';

/** Other rows shown in the background (as snap targets) while editing. 'filtered' is only the rows matching the filter */
export type OtherShapes = 'none' | 'filtered' | 'all';

export interface GeometryEditCancelEvent {
  rowId: string;
  columnId: string;
  /** Whether the shape was changed in the editor */
  changed: boolean;
  /** Value when editing started */
  value: unknown;
  /** Shape being edited (undefined when it cannot be combined into one geometry) */
  draft: Geometry | null | undefined;
}

export interface GeometryPluginOptions {
  /**
   * Called on Back or Cancel (whether or not there are changes). Return false to keep editing.
   * When omitted, a confirmation dialog is shown only when there are changes
   */
  onEditCancel?: (e: GeometryEditCancelEvent) => boolean | void | Promise<boolean | void>;
  /** MapLibre style of the background map (default: OpenStreetMap raster tiles, darkened) */
  mapStyle?: StyleSpecification | string;
  /** How far the editor expands. 'grid' is the whole grid, 'viewport' the whole screen (can also be switched in the editor) */
  editorScope?: 'grid' | 'viewport';
  /** Other rows shown in the background when the editor opens (default: 'filtered') */
  otherShapes?: OtherShapes;
  /**
   * Max number of the other rows' shapes shown in the background (default: 5000). Counted in row order; the rest is not shown (the editor header shows "First n shapes").
   * With 100,000 rows, opening and each switch block for a few hundred ms. Infinity for no limit
   */
  otherShapesLimit?: number;
  /** Extent when there is no value */
  initialView?: MapView;
  /**
   * Converts a cell value to a GeoJSON Geometry (e.g. WKT or EWKT strings). Values that cannot be read as a shape give null (the editor treats them as "replace").
   * When omitted, only cell values that are GeoJSON Geometry are read. Called for the preview, when editing starts and for the other rows in the background (all filtered rows), so keep it light
   */
  parseGeometry?: (value: unknown) => Geometry | null;
  /**
   * Converts the committed GeoJSON back to the cell value's format (becomes the value passed to onCommit). original is the cell value when editing started (e.g. to carry over the SRID).
   * geometry is null when all shapes are deleted and committed (for nullable columns). When omitted, the GeoJSON is passed as is.
   * Changes are detected by comparing the converted GeoJSON, so a difference in format alone is not a change
   */
  formatGeometry?: (geometry: Geometry | null, original: unknown) => unknown;
  /** Color of the preview shape */
  color?: string;
  /** Toolbar modes (default: all) */
  tools?: readonly DrawTool[];
  /** Wording of the drawing tools (default: that of the <DrawLocaleProvider> above; without one, DRAW_LOCALE_JA when the grid's language is Japanese, otherwise DRAW_LOCALE_EN) */
  locale?: DrawLocale;
  drawTheme?: DrawTheme;
}

export type ResolvedGeometryOptions = Required<
  Pick<GeometryPluginOptions, 'mapStyle' | 'editorScope' | 'otherShapes' | 'otherShapesLimit' | 'initialView' | 'color' | 'drawTheme'>
> &
  Pick<GeometryPluginOptions, 'tools' | 'locale' | 'onEditCancel' | 'parseGeometry' | 'formatGeometry'>;
