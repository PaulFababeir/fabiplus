import { useLayoutEffect, useRef, useState } from 'react';

import styles from './ScrollText.module.css';

/** Milliseconds of travel per pixel, plus a fixed pause at each end — the cast chips' pace. */
const SCROLL_MS_PER_PX = 14;
const SCROLL_BASE_MS = 1100;

interface ScrollTextProps {
  children: string;
  className?: string;
}

/**
 * One line of text in a fixed-width box. If it fits, it is just text. If it
 * does not, the end fades out, and while the pointer or focus is on the
 * nearest `data-scroll-host` ancestor the text walks across to its last
 * letter and back — so a row of these keeps one width and still lets every
 * title be read in full.
 *
 * The overrun is the difference between two measured widths, which CSS cannot
 * know, so it is measured here and handed to the animation as a custom
 * property. Re-measured when the box resizes, since fonts settling after
 * first layout change the answer.
 *
 * No `title`: a native tooltip a second later would repeat what the scroll is
 * already showing, on top of it. Callers label the control itself.
 */
export function ScrollText({ children, className }: ScrollTextProps): React.JSX.Element {
  const viewportRef = useRef<HTMLSpanElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);
  const [shift, setShift] = useState(0);

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    const text = textRef.current;
    if (!viewport || !text) return;

    const measure = (): void =>
      setShift(Math.max(0, Math.ceil(text.scrollWidth - viewport.clientWidth)));
    measure();

    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    observer.observe(text);
    return () => observer.disconnect();
  }, [children]);

  return (
    <span
      ref={viewportRef}
      className={className ? `${styles.viewport} ${className}` : styles.viewport}
      data-scrolls={shift > 0}
      style={
        {
          '--scroll-shift': `${-shift}px`,
          '--scroll-ms': `${SCROLL_BASE_MS + shift * SCROLL_MS_PER_PX}ms`
        } as React.CSSProperties
      }
    >
      <span ref={textRef} className={styles.text}>
        {children}
      </span>
    </span>
  );
}
