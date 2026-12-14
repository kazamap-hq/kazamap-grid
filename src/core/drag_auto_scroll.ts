// Auto-scroll while dragging (used by drag selection of cell ranges and row checkboxes)

/** Scrolling starts within this distance (px) of an edge */
export const AUTO_SCROLL_EDGE = 32;
/** Maximum scroll distance per frame (px) */
export const AUTO_SCROLL_MAX_STEP = 40;

/**
 * Scroll distance per frame from the mouse position (`pos`) and the scrollable span (`start` to `end`, in viewport
 * coordinates). Negative toward start, positive toward end, 0 away from the edges. Faster the further past the edge,
 * capped at AUTO_SCROLL_MAX_STEP
 */
export const autoScrollStep = (pos: number, start: number, end: number): number => {
  // When the span is so narrow that the edge bands overlap, only the nearer side counts
  const edge = Math.min(AUTO_SCROLL_EDGE, Math.max(0, (end - start) / 2));
  const speed = (depth: number) => Math.min(AUTO_SCROLL_MAX_STEP, Math.ceil(depth / 4));
  if (pos < start + edge) return -speed(start + edge - pos);
  if (pos > end - edge) return speed(pos - (end - edge));
  return 0;
};

/** When outside the frame, look for a cell this far inside the bottom / right edges (overlay scrollbars; Chrome on macOS shows one in the bottom 16px while scrolling) */
export const SCROLLBAR_INSET = 20;

export interface AutoScrollBounds {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface DragAutoScroll {
  /** Called when the mouse moves (viewport coordinates) */
  move: (x: number, y: number) => void;
  stop: () => void;
}

/**
 * Auto-scrolls `el` following the mouse. `bounds` is the area whose edges trigger scrolling (excluding the header and
 * pinned columns). While scrolling, `onScroll` is called every frame before moving (no mousemove fires since the mouse
 * is still), with the position clamped into `probe` (default: bounds).
 * Pass a `probe` that includes the pinned columns so cells over them can be found (inside probe, the mouse position is
 * used as is even outside bounds).
 * `scale` is how many px of rows one px of scrollTop covers (compressed scrolling). The vertical step is divided by it
 * so the speed over rows stays the same
 */
export const startDragAutoScroll = (
  el: HTMLElement,
  options: {
    bounds: () => AutoScrollBounds;
    probe?: () => AutoScrollBounds;
    horizontal: boolean;
    onScroll: (x: number, y: number) => void;
    scale?: () => number;
  },
): DragAutoScroll => {
  let point: { x: number; y: number } | null = null;
  let frame = 0;
  // Accumulates sub-pixel vertical movement for compressed scrolling
  let carry = 0;
  const tick = () => {
    frame = 0;
    if (!point) return;
    const b = options.bounds();
    // Do nothing for a frame without size (not rendered yet, or hidden)
    if (b.bottom <= b.top || b.right <= b.left) return;
    const dy = autoScrollStep(point.y, b.top, b.bottom);
    const dx = options.horizontal ? autoScrollStep(point.x, b.left, b.right) : 0;
    if (!dx && !dy) {
      carry = 0;
      return;
    }
    // Find the cell under the mouse before scrolling (rows for the previous frame's scroll are rendered by now; right
    // after scrolling, the position may hit an area not rendered yet). Outside the frame (probe), use the nearest
    // position inside it, kept SCROLLBAR_INSET inside the bottom / right edges to avoid overlay scrollbars (macOS etc.,
    // which take no space and appear only while scrolling)
    const p = options.probe?.() ?? b;
    const clamp = (v: number, lo: number, hi: number) => Math.max(lo + 1, Math.min(v, hi - SCROLLBAR_INSET));
    options.onScroll(clamp(point.x, p.left, p.right), clamp(point.y, p.top, p.bottom));
    carry += dy / Math.max(1, options.scale?.() ?? 1);
    const stepY = Math.trunc(carry);
    carry -= stepY;
    if (stepY) el.scrollTop += stepY;
    if (dx) el.scrollLeft += dx;
    frame = requestAnimationFrame(tick);
  };
  return {
    move: (x, y) => {
      point = { x, y };
      if (!frame) tick();
    },
    stop: () => {
      point = null;
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
    },
  };
};
