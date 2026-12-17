import { useEffect, useRef } from 'react';

import { onRipple } from '@renderer/lib/ripple';
import styles from './RippleField.module.css';

/** Distance between dots, in CSS pixels. */
const SPACING = 12;
const DOT = 3;

/** How fast the front travels, and how long until the field is dark again. */
const SPEED_PX_PER_S = 450;
const DURATION_MS = 3400;

/** Concentric rings per ripple, how far apart, and how soft each band is. */
const RINGS = 3;
const RING_GAP = 70;
const BAND = 14;

/**
 * Brightest a dot ever gets, right by the poster. Below full: at full, with
 * the rings holding their strength across the window, it was too much. It
 * stays high enough to see on a bright backdrop because the decay below,
 * not a low peak, is what keeps it calm.
 */
const PEAK_ALPHA = 0.85;
/** Fades with distance, so the rings are strongest by the poster and thin out. */
const REACH = 1700;
/**
 * Above 1, the fade over time front-loads: bright for the first beat, then a
 * long, steady dimming rather than a hold at full and a drop at the end.
 */
const DECAY = 1.3;
/**
 * Below 1, lifts the soft edges of each band toward the crest, so a ring reads
 * as a line of dots rather than a few bright ones in a faint smear.
 */
const CURVE = 0.7;

/**
 * How far a ring strays from a circle, as a fraction of its radius, summed
 * over the harmonics below. A real ripple is never round — the surface is
 * uneven, and the wave is faster in some directions than others.
 */
const WOBBLE = [
  { lobes: 2, amount: 0.05 },
  { lobes: 3, amount: 0.04 },
  { lobes: 5, amount: 0.025 },
  { lobes: 8, amount: 0.012 }
] as const;

/** Alpha is drawn in steps so each frame batches into a few fills, not thousands. */
const LEVELS = 14;
const COLOUR = '205 222 255';

/** The widest and narrowest a ring can be, for skipping dots it cannot reach. */
const MAX_WARP = 1 + WOBBLE.reduce((sum, { amount }) => sum + amount, 0);
const MIN_WARP = 2 - MAX_WARP;

interface Dot {
  x: number;
  y: number;
  /** A fixed 0–1 value per dot: some catch more light than others. */
  sheen: number;
}

/**
 * One ripple, with everything about each dot that does not change over its
 * life worked out once when it starts: distance, how far each ring's
 * wobble moves that direction, the glint, the distance falloff. A frame is
 * then a few multiplications per dot. Recomputing the angle and four sines
 * per ring every frame cost about 15ms a frame at this density — the whole
 * budget.
 */
interface Wave {
  start: number;
  dist: Float32Array;
  /** Per dot, per ring: the ring's radius there as a fraction of a circle's. */
  warp: Float32Array;
  /** Per dot: glint × distance falloff × sheen, everything that only scales. */
  gain: Float32Array;
}

/** A stable 0–1 value per position, so the shimmer does not flicker frame to frame. */
function hash(x: number, y: number): number {
  const n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return n - Math.floor(n);
}

function makeWave(dots: readonly Dot[], x: number, y: number, start: number): Wave {
  // Random per ripple, so no two share a shape.
  const phases = WOBBLE.map(() => Math.random() * Math.PI * 2);
  const glintAt = Math.random() * Math.PI * 2;

  const dist = new Float32Array(dots.length);
  const warp = new Float32Array(dots.length * RINGS);
  const gain = new Float32Array(dots.length);

  dots.forEach((dot, i) => {
    const dx = dot.x - x;
    const dy = dot.y - y;
    const angle = Math.atan2(dy, dx);
    dist[i] = Math.hypot(dx, dy);

    // Each ring keeps the same character but slides round a little, so the
    // trailing rings are not exact copies of the first.
    for (let ring = 0; ring < RINGS; ring += 1) {
      let w = 1;
      for (let h = 0; h < WOBBLE.length; h += 1) {
        const { lobes, amount } = WOBBLE[h]!;
        w += amount * Math.sin(lobes * angle + phases[h]! + ring * 0.45);
      }
      warp[i * RINGS + ring] = w;
    }

    // Brighter on one side than the other, like light catching the crest.
    const glint = 0.7 + 0.3 * Math.sin(angle + glintAt);
    gain[i] = glint * Math.exp(-dist[i]! / REACH) * dot.sheen;
  });

  return { start, dist, warp, gain };
}

/** Strength of `wave` at dot `i`, `elapsed` ms in. */
function intensity(wave: Wave, i: number, elapsed: number): number {
  const d = wave.dist[i]!;
  const front = (elapsed / 1000) * SPEED_PX_PER_S;
  // Outside the leading ring, or well inside the trailing one: dark.
  if (d > front * MAX_WARP + BAND * 3) return 0;
  if (d < (front - (RINGS - 1) * RING_GAP) * MIN_WARP - BAND * 3) return 0;

  let sum = 0;
  for (let ring = 0; ring < RINGS; ring += 1) {
    const radius = (front - ring * RING_GAP) * wave.warp[i * RINGS + ring]!;
    const offset = d - radius;
    if (radius <= 0 || offset > BAND * 3 || offset < -BAND * 3) continue;
    sum += Math.exp(-((offset / BAND) ** 2)) * (1 - ring * 0.26);
  }
  if (sum === 0) return 0;

  // Fade in over the first beat, then fade out for the whole of the rest —
  // a ripple loses energy from the moment it starts, it does not hold.
  const t = elapsed / DURATION_MS;
  const envelope = Math.min(1, t / 0.06) * (1 - t) ** DECAY;
  return sum * envelope * wave.gain[i]!;
}

/**
 * A field of dots across the whole window, dark until something ripples it:
 * rings of lit dots spreading from a poster when it is chosen, the way a
 * stone's rings cross a pond. It sits above the page background and below
 * the content, so it shows only in the gaps — around the posters, behind the
 * sidebar — and never over artwork or text.
 *
 * A canvas, not elements: a dot field at this spacing is around ten thousand
 * points, and the loop only runs while a ripple is alive. Nothing is drawn,
 * and no frame is requested, the rest of the time.
 */
export function RippleField(): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    const waves: Wave[] = [];
    let dots: Dot[] = [];
    let frame = 0;
    let width = 0;
    let height = 0;

    // The grid is laid out once per window size, not once per frame.
    const fit = (): void => {
      const dpr = window.devicePixelRatio || 1;
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // A ripple's tables index into the old grid; it would draw nonsense.
      waves.length = 0;
      dots = [];
      for (let y = SPACING / 2; y < height; y += SPACING) {
        for (let x = SPACING / 2; x < width; x += SPACING) {
          dots.push({ x, y, sheen: 0.75 + 0.5 * hash(x, y) });
        }
      }
    };

    const draw = (now: number): void => {
      for (let i = waves.length - 1; i >= 0; i -= 1) {
        if (now - waves[i]!.start >= DURATION_MS) waves.splice(i, 1);
      }
      ctx.clearRect(0, 0, width, height);
      if (waves.length === 0) {
        frame = 0;
        return;
      }

      const buckets: number[][] = Array.from({ length: LEVELS }, () => []);
      for (let i = 0; i < dots.length; i += 1) {
        let value = 0;
        for (const wave of waves) value += intensity(wave, i, now - wave.start);
        if (value === 0) continue;
        const level = Math.min(LEVELS - 1, Math.floor(Math.min(1, value) ** CURVE * LEVELS));
        if (level > 0) buckets[level]!.push(dots[i]!.x, dots[i]!.y);
      }

      buckets.forEach((points, level) => {
        if (points.length === 0) return;
        // The top step is full PEAK_ALPHA, so the crest really is that bright.
        ctx.fillStyle = `rgb(${COLOUR} / ${((level / (LEVELS - 1)) * PEAK_ALPHA).toFixed(3)})`;
        ctx.beginPath();
        // Round, not squares: at 3px a square dot reads as a pixel, not a bead.
        for (let i = 0; i < points.length; i += 2) {
          ctx.moveTo(points[i]! + DOT / 2, points[i + 1]!);
          ctx.arc(points[i]!, points[i + 1]!, DOT / 2, 0, Math.PI * 2);
        }
        ctx.fill();
      });

      frame = requestAnimationFrame(draw);
    };

    fit();
    window.addEventListener('resize', fit);

    const stop = onRipple((x, y) => {
      if (reduced.matches) return;
      waves.push(makeWave(dots, x, y, performance.now()));
      if (frame === 0) frame = requestAnimationFrame(draw);
    });

    return () => {
      stop();
      window.removeEventListener('resize', fit);
      cancelAnimationFrame(frame);
    };
  }, []);

  return <canvas ref={canvasRef} className={styles.field} aria-hidden="true" />;
}
