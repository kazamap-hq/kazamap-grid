/**
 * Position (position: fixed) of a floating filter popover: below the anchor, or above it when it does not fit.
 * Never narrower than the anchor, and kept inside the viewport horizontally
 */
export const popoverPositionOf = (anchor: HTMLElement, minWidth: number, height: number) => {
  const r = anchor.getBoundingClientRect();
  const width = Math.max(r.width, minWidth);
  const below = r.bottom + 4 + height <= window.innerHeight;
  return {
    width,
    top: below ? r.bottom + 4 : Math.max(8, r.top - height - 4),
    left: Math.min(Math.max(8, r.left), window.innerWidth - width - 8),
  };
};
