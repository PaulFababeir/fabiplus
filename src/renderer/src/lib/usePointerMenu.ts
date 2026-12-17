import { useLayoutEffect, type RefObject } from 'react';

/** Gap kept between a menu and the window edge it was pushed back from. */
const EDGE = 8;

/**
 * Places a right-click menu at the pointer, then pulls it back inside the
 * window if it would overflow the right or bottom edge.
 *
 * Measured rather than computed from a constant: the menus size to their
 * longest item, so their width depends on the label ("Mark as unwatched" is
 * wider than "Mark as watched"). Each one used to carry a `MENU_WIDTH` that had
 * to be kept in step with its stylesheet by hand. A layout effect runs before
 * paint, so a menu that has to move is never drawn in the wrong place first.
 */
export function usePointerMenu(
  ref: RefObject<HTMLElement | null>,
  at: { x: number; y: number } | null
): void {
  const x = at?.x;
  const y = at?.y;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || x === undefined || y === undefined) return;

    const { width, height } = el.getBoundingClientRect();
    el.style.left = `${Math.max(EDGE, Math.min(x, window.innerWidth - width - EDGE))}px`;
    el.style.top = `${Math.max(EDGE, Math.min(y, window.innerHeight - height - EDGE))}px`;
  }, [ref, x, y]);
}
