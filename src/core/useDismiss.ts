import { useEffect, useRef, type RefObject } from 'react';

type Target = RefObject<HTMLElement | null> | HTMLElement | null;

const elementOf = (t: Target) => (t && 'current' in t ? t.current : t);

/**
 * Closes a popup on a click outside `targets`, a window resize, Esc, or a scroll that moved it.
 * With `anchor`, a scroll does not close it unless the anchor moved (e.g. a scroll caused by filtering out rows).
 * When closed with Esc, focus goes back to `focusOnEscape` (default: anchor)
 */
export function useDismiss(onClose: () => void, targets: Target[], anchor?: HTMLElement | null, focusOnEscape: HTMLElement | null | undefined = anchor) {
  const latest = useRef({ onClose, targets });
  latest.current = { onClose, targets };
  useEffect(() => {
    const outside = (e: Event) => !latest.current.targets.some(t => elementOf(t)?.contains(e.target as Node));
    const close = () => latest.current.onClose();
    const start = anchor?.getBoundingClientRect();
    const moved = () => {
      if (!anchor || !start) return true;
      const r = anchor.getBoundingClientRect();
      return Math.abs(r.top - start.top) > 1 || Math.abs(r.left - start.left) > 1;
    };
    const onDown = (e: MouseEvent) => {
      if (outside(e)) close();
    };
    const onScroll = (e: Event) => {
      if (outside(e) && moved()) close();
    };
    // After closing with Esc, move focus back to the button that opened it (anchor); otherwise focus drops to body and
    // the keyboard position is lost. Focus elsewhere outside the popup (Esc pressed there) is left alone
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const active = document.activeElement;
      const lost = !active || active === document.body || latest.current.targets.some(t => elementOf(t)?.contains(active));
      close();
      if (lost && focusOnEscape?.isConnected) focusOnEscape.focus({ preventScroll: true });
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', close);
    };
  }, [anchor, focusOnEscape]);
}
