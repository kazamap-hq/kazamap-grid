import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { CellRenderContext } from '../../types';
import { SpatialBadge } from '../../components/SpatialBadge';
import { geometryText } from '../../core/spatial';
import { useDismiss } from '../../core/useDismiss';
import { useGridLocale } from '../../core/locales';
import { addPreviewLayers, readGeometry, useMapInstance } from './map';
import type { ResolvedGeometryOptions } from './options';
import { usePortalStyle } from '../../core/portal_style';

/** Delay before a click opens the popup, to tell it apart from a double-click (edit) */
const CLICK_DELAY_MS = 220;
const POPUP_WIDTH = 340;
const POPUP_HEIGHT = 272;

type Props = Pick<CellRenderContext<unknown>, 'value' | 'editable' | 'startEdit' | 'focusGeometry'> & { options: ResolvedGeometryOptions };

/**
 * A badge. Click opens the map popup, double-click edits (the grid opens it as a cell double-click).
 * When not editable and onGeometryFocus is set, double-click moves the map to this extent (also handled by the grid)
 */
export function GeometryCell({ value, editable, startEdit, focusGeometry, options }: Props) {
  const anchor = useRef<HTMLButtonElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const { messages: m } = useGridLocale();
  useEffect(() => () => clearTimeout(timer.current), []);

  if (value === null || value === undefined) return <SpatialBadge value={value} />;

  return (
    <>
      <button
        ref={anchor}
        type="button"
        className="kz-geom-cell"
        // Like other controls inside cells, Tab does not stop here (keyboard input goes to the grid)
        tabIndex={-1}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={editable ? m.geometry.cellHintEditable : focusGeometry ? m.geometry.cellHintFocus : m.geometry.cellHint}
        onClick={() => {
          clearTimeout(timer.current);
          timer.current = setTimeout(() => setOpen(o => !o), CLICK_DELAY_MS);
        }}
        onDoubleClick={() => {
          clearTimeout(timer.current);
          setOpen(false);
        }}
      >
        <SpatialBadge value={value} />
      </button>
      {open && anchor.current && (
        <GeometryPopup
          anchor={anchor.current}
          value={value}
          editable={editable}
          options={options}
          onClose={() => setOpen(false)}
          onEdit={() => {
            setOpen(false);
            startEdit();
          }}
        />
      )}
    </>
  );
}

interface PopupProps {
  anchor: HTMLElement;
  value: unknown;
  editable: boolean;
  options: ResolvedGeometryOptions;
  onClose: () => void;
  onEdit: () => void;
}

function GeometryPopup({ anchor, value, editable, options, onClose, onEdit }: PopupProps) {
  const portalStyle = usePortalStyle();
  const { messages: m } = useGridLocale();
  const root = useRef<HTMLDivElement>(null);
  const mapEl = useRef<HTMLDivElement>(null);
  const geometry = useMemo(() => readGeometry(value, options.parseGeometry), [value, options.parseGeometry]);
  const map = useMapInstance(mapEl, options.mapStyle, geometry, options.initialView);
  const [position] = useState(() => {
    const r = anchor.getBoundingClientRect();
    const below = r.bottom + 4 + POPUP_HEIGHT <= window.innerHeight;
    return {
      top: below ? r.bottom + 4 : Math.max(8, r.top - POPUP_HEIGHT - 4),
      left: Math.min(Math.max(8, r.left), window.innerWidth - POPUP_WIDTH - 8),
    };
  });

  useEffect(() => {
    if (map && geometry) addPreviewLayers(map, geometry, options.color);
  }, [map]); // eslint-disable-line react-hooks/exhaustive-deps -- once, when the map is created

  // Close when the grid scrolls, since the cell moves.
  // Esc returns focus to the grid (returning it to the button in the cell would stop arrow keys from moving between cells)
  const [grid] = useState(() => anchor.closest<HTMLElement>('[role="grid"]') ?? anchor);
  useDismiss(onClose, [root, anchor], anchor, grid);

  // React events bubble up to the cell and row even through a portal (stop them so a row click or a cell double-click, i.e. edit, does not run)
  const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();

  return createPortal(
    <div
      ref={root}
      className="kz-geom-popup"
      role="dialog"
      aria-label={geometryText(value)}
      style={{ ...portalStyle, ...position, width: POPUP_WIDTH, height: POPUP_HEIGHT }}
      onClick={stop}
      onDoubleClick={stop}
      onMouseDown={stop}
    >
      <div ref={mapEl} className="kz-geom-popup-map">
        {!geometry && <div className="kz-geom-popup-empty">{m.geometry.notGeoJson}</div>}
      </div>
      <div className="kz-geom-popup-footer">
        <span className="kz-geom-popup-summary">{geometryText(value)}</span>
        {editable && (
          <button type="button" className="kz-geom-btn kz-geom-btn-primary" onClick={onEdit}>
            {m.geometry.edit}
          </button>
        )}
        <button type="button" className="kz-geom-btn" onClick={onClose}>
          {m.geometry.close}
        </button>
      </div>
    </div>,
    document.body,
  );
}
