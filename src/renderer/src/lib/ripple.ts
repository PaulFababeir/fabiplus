/**
 * Starts a ripple across the app's dot field from the centre of `el`.
 *
 * A plain listener set rather than store state: a ripple is an event, not
 * something to render from, and routing it through `useUi` would re-render
 * every subscriber of that store — the app root among them — to draw pixels
 * on a canvas that does not need React at all.
 */
type Listener = (x: number, y: number) => void;

const listeners = new Set<Listener>();

export function rippleFrom(el: Element): void {
  const rect = el.getBoundingClientRect();
  const x = rect.left + rect.width / 2;
  const y = rect.top + rect.height / 2;
  listeners.forEach((listener) => listener(x, y));
}

export function onRipple(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
