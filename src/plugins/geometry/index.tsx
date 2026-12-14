import type { CellEditorProps, KazamapGridPlugin } from '../../types';
import { GeometryCell } from './GeometryCell';
import { GeometryEditor } from './GeometryEditor';
import { DEFAULT_MAP_STYLE } from './map';
import type { GeometryPluginOptions, ResolvedGeometryOptions } from './options';

/** Default limit on the other rows' shapes shown in the background (about 50ms to open with 10,000; 100,000 blocks for a few hundred ms) */
const DEFAULT_OTHER_SHAPES_LIMIT = 5000;

export { DEFAULT_MAP_STYLE, isGeoJsonGeometry, type MapView } from './map';
export type { GeometryEditCancelEvent, GeometryPluginOptions, OtherShapes } from './options';
export { useSpatialGridSync, type SpatialGridProps, type SpatialGridSyncOptions, type SpatialGridSyncResult } from './sync';

/**
 * Shows and edits geometry columns on a map (uses maplibre-gl and react-maplibre-draw).
 * Click opens a map popup; double-click (or Edit in the popup) opens a larger map to edit.
 * Values are GeoJSON Geometry (convert WKT and others with parseGeometry and formatGeometry). Reuse the returned plugin (creating it on every render recreates the editor)
 */
export const geometryPlugin = (options: GeometryPluginOptions = {}): KazamapGridPlugin => {
  const resolved: ResolvedGeometryOptions = {
    mapStyle: options.mapStyle ?? DEFAULT_MAP_STYLE,
    editorScope: options.editorScope ?? 'grid',
    otherShapes: options.otherShapes ?? 'filtered',
    otherShapesLimit: options.otherShapesLimit ?? DEFAULT_OTHER_SHAPES_LIMIT,
    initialView: options.initialView ?? { center: [139.767, 35.681], zoom: 10 },
    color: options.color ?? '#2563eb',
    tools: options.tools,
    locale: options.locale,
    drawTheme: options.drawTheme ?? 'light',
    onEditCancel: options.onEditCancel,
    parseGeometry: options.parseGeometry,
    formatGeometry: options.formatGeometry,
  };
  const Editor = (props: CellEditorProps<unknown>) => <GeometryEditor {...props} options={resolved} />;
  return {
    name: 'geometry',
    dataTypes: ['geometry'],
    renderCell: ctx => <GeometryCell value={ctx.value} editable={ctx.editable} startEdit={ctx.startEdit} focusGeometry={ctx.focusGeometry} options={resolved} />,
    editor: Editor,
    editorPlacement: 'grid',
  };
};
