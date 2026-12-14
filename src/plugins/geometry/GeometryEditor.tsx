import { useContext, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { NavigationControl } from 'maplibre-gl';
import { DRAW_LOCALE_EN, DRAW_LOCALE_JA, DrawLocaleContext, MapLibreDraw, type GeoJsonInput } from '@kazamap/react-maplibre-draw';
import type { CellEditorProps } from '../../types';
import { isEqualValue } from '../../core/edit_buffer';
import { geometryText } from '../../core/spatial';
import { baseOf, fromDrawValue, normalizeDrawValue, readGeometry, toDrawValue, useMapInstance } from './map';
import type { OtherShapes, ResolvedGeometryOptions } from './options';
import { formatMessage, useGridLocale, type GridMessages } from '../../core/locales';
import { isComposingKey } from '../../core/ime';

const OTHER_SHAPES: OtherShapes[] = ['none', 'filtered', 'all'];
/** Elements Tab cycles through (in viewport mode) */
const FOCUSABLE = 'button:not([disabled]), select:not([disabled]), input:not([disabled]), textarea:not([disabled]), a[href], [tabindex]';
const otherLabelOf = (k: OtherShapes, m: GridMessages) => ({ none: m.geometry.othersNone, filtered: m.geometry.othersFiltered, all: m.geometry.othersAll })[k];

/**
 * The shape editor. Expands the map over the whole grid (or the whole screen) and edits one geometry with react-maplibre-draw.
 * Shapes of the other rows in the same column are shown as the base (not edited, snap targets)
 */
export function GeometryEditor({
  value,
  rowId,
  columnId,
  title,
  column,
  onCommit,
  onCancel,
  gridElement,
  getColumnValues,
  options,
}: CellEditorProps<unknown> & { options: ResolvedGeometryOptions }) {
  const { lang, messages: m } = useGridLocale();
  // Wording of the drawing tools: options.locale, then the <DrawLocaleProvider> above, then the grid's language (Japanese, otherwise English)
  const contextDrawLocale = useContext(DrawLocaleContext);
  const drawLocale = options.locale ?? contextDrawLocale ?? (/^ja\b/i.test(lang) ? DRAW_LOCALE_JA : DRAW_LOCALE_EN);
  const { parseGeometry, formatGeometry } = options;
  const geometry = useMemo(() => readGeometry(value, parseGeometry), []); // eslint-disable-line react-hooks/exhaustive-deps -- the value when editing started
  // Values that cannot be read as a shape (WKT without parseGeometry, summaries, etc.) are redrawn and replaced
  const replacing = value !== null && value !== undefined && !geometry;
  const [draft, setDraft] = useState<GeoJsonInput>(() => toDrawValue(geometry));
  const [scope, setScope] = useState(options.editorScope);
  const [others, setOthers] = useState<OtherShapes>(options.otherShapes);
  const mapEl = useRef<HTMLDivElement>(null);
  const map = useMapInstance(mapEl, options.mapStyle, geometry, options.initialView);

  useEffect(() => {
    map?.addControl(new NavigationControl({ showCompass: false }), 'top-right');
  }, [map]);
  // Remeasure the map after switching the size
  useEffect(() => {
    map?.resize();
  }, [map, scope]);

  // base rebuilds the snap index whenever it is a new object, so create it only when switched
  // Too many would block while rebuilding the map and the snap index, so up to otherShapesLimit in row order
  const { base, truncated } = useMemo(
    () => (others === 'none' ? { base: null, truncated: false } : baseOf(getColumnValues(others), rowId, parseGeometry, options.otherShapesLimit)),
    [others], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const result = fromDrawValue(draft);
  // When replacing, cannot apply until something is drawn (clearing is the NULL button)
  const changed = result !== undefined && (replacing ? result !== null : !isEqualValue(result, geometry));
  // Deleting all shapes gives NULL (cannot apply unless nullable)
  const applicable = changed && (result !== null || Boolean(column.nullable));

  const apply = () => {
    if (result === undefined || (result === null && !column.nullable)) return;
    onCommit(formatGeometry ? formatGeometry(result, value) : result);
  };

  const [confirming, setConfirming] = useState(false);
  // Back or Cancel. Delegated to onEditCancel when given, otherwise confirms only when there are changes
  const requestCancel = async () => {
    if (options.onEditCancel) {
      const ok = await options.onEditCancel({ rowId, columnId, changed, value, draft: result });
      if (ok !== false) onCancel();
      return;
    }
    if (changed) setConfirming(true);
    else onCancel();
  };

  // React events bubble up to the grid even through a portal, so stop them
  const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (e.defaultPrevented || isComposingKey(e)) return;
    // Esc is the same as Back or Cancel. Except Esc inside the map (including the drawing toolbar), which cancels drawing or clears the selection.
    // While the confirmation dialog is shown, the dialog handles closing
    if (e.key === 'Escape') {
      if (confirming || mapEl.current?.contains(e.target as Node)) return;
      e.preventDefault();
      void requestCancel();
      return;
    }
    // In viewport mode it is modal: Tab cycles to the first or last element instead of leaving to the page behind. Inside the grid it is a box in the grid, so no cycling
    if (e.key === 'Tab' && scope === 'viewport' && root.current) {
      const focusables = [...root.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(el => el.tabIndex >= 0 && !el.closest('[hidden], [inert]'));
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      if (e.shiftKey ? active === first || active === root.current : active === last) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    }
  };

  // Move focus into the editor even when opened with the keyboard (Enter) (left on the grid, Delete and arrow keys would act on the cells behind).
  // On close, the grid moves focus back to itself
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!root.current?.contains(document.activeElement)) root.current?.focus({ preventScroll: true });
  }, []);

  return createPortal(
    <div
      ref={root}
      className={`kz-geom-editor kz-geom-editor-${scope}`}
      role="dialog"
      aria-label={title}
      aria-modal={scope === 'viewport' || undefined}
      tabIndex={-1}
      onClick={stop}
      onDoubleClick={stop}
      onKeyDown={onKeyDown}
    >
      <div className="kz-geom-editor-header">
        <button type="button" className="kz-geom-btn kz-geom-btn-icon" title={m.geometry.back} aria-label={m.geometry.back} onClick={requestCancel}>
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
            <path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <div className="kz-geom-editor-title">
          <b>{title}</b>
          <code>{rowId}</code>
          <span className="kz-geom-editor-summary">{result === undefined ? m.geometry.notSingle : geometryText(result) || m.geometry.empty}</span>
        </div>
        <label className="kz-geom-editor-field">
          {m.geometry.others}
          <select value={others} onChange={e => setOthers(e.target.value as OtherShapes)}>
            {OTHER_SHAPES.map(k => (
              <option key={k} value={k}>
                {otherLabelOf(k, m)}
              </option>
            ))}
          </select>
          {base && (
            <span className="kz-geom-editor-count" title={truncated ? m.geometry.othersLimitedHint : undefined}>
              {formatMessage(truncated ? m.geometry.othersLimited : m.geometry.othersCount, { n: base.features.length }, lang)}
            </span>
          )}
        </label>
        <button type="button" className="kz-geom-btn" onClick={() => setScope(s => (s === 'grid' ? 'viewport' : 'grid'))}>
          {scope === 'grid' ? m.geometry.viewport : m.geometry.grid}
        </button>
        {column.nullable && column.enableNullButton !== false && (
          // NULL also goes through formatGeometry (same value as deleting all shapes and applying)
          <button type="button" className="kz-geom-btn" onClick={() => (value === null ? onCancel() : onCommit(formatGeometry ? formatGeometry(null, value) : null))}>
            NULL
          </button>
        )}
        <button type="button" className="kz-geom-btn" onClick={requestCancel}>
          {m.geometry.cancel}
        </button>
        <button type="button" className="kz-geom-btn kz-geom-btn-primary" disabled={!applicable} onClick={apply}>
          {m.geometry.apply}
        </button>
      </div>
      {replacing && <div className="kz-geom-editor-notice">{m.geometry.replacing}</div>}
      <div ref={mapEl} className="kz-geom-editor-map" />
      <MapLibreDraw
        map={map}
        value={draft}
        onChange={after => setDraft(normalizeDrawValue(after))}
        base={base}
        tools={options.tools}
        locale={drawLocale}
        theme={options.drawTheme}
      />
      {confirming && (
        <div
          className="kz-geom-confirm-backdrop"
          onKeyDown={e => {
            if (e.key === 'Escape') setConfirming(false);
          }}
        >
          <div className="kz-geom-confirm" role="alertdialog" aria-modal="true" aria-labelledby="kz-geom-confirm-title">
            <div id="kz-geom-confirm-title" className="kz-geom-confirm-title">
              {m.geometry.confirmTitle}
            </div>
            <div className="kz-geom-confirm-body">{m.geometry.confirmBody}</div>
            <div className="kz-geom-confirm-actions">
              <button type="button" className="kz-geom-btn" autoFocus onClick={() => setConfirming(false)}>
                {m.geometry.keepEditing}
              </button>
              <button type="button" className="kz-geom-btn kz-geom-btn-danger" onClick={onCancel}>
                {m.geometry.discard}
              </button>
              {applicable && (
                <button type="button" className="kz-geom-btn kz-geom-btn-primary" onClick={apply}>
                  {m.geometry.applyAndClose}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>,
    // Same element in viewport mode too (moving it would recreate the map and lose the undo history)
    gridElement ?? document.body,
  );
}
