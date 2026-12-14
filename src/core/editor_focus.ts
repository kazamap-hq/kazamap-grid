import { useEffect, useRef, type RefObject } from 'react';

/** Whether focus moved to another input, button, etc. (where the user wants to keep working) */
export const movedToControl = (next: EventTarget | null): boolean =>
  next instanceof Element && next.closest('input, textarea, select, button, [contenteditable="true"], [contenteditable=""]') !== null;

/**
 * Whether a pointer is being pressed somewhere on the page (true from pointerdown until the next task).
 * An editor that cannot commit moves focus back to its input when focus leaves by keyboard (Tab etc.), but not when
 * the user clicks outside (otherwise page text could not be selected and the map could not be used while it is open)
 */
export const usePointerDown = (): RefObject<boolean> => {
  const down = useRef(false);
  useEffect(() => {
    const onDown = () => {
      down.current = true;
      setTimeout(() => {
        down.current = false;
      });
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, []);
  return down;
};
