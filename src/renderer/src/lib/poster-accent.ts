import { useEffect, useState } from 'react';

/**
 * A film's accent, taken from its poster: the hue that dominates it, made
 * light enough to read on the dark page and to carry dark text as a fill.
 *
 * "Dominant" means the most *striking* colour, not the most pixels. Most
 * posters are mostly black, white, grey or skin, none of which is an accent:
 * a black-and-white poster with a red title, or a grey one with a green
 * glow, should take the red or the green however little of it there is.
 *
 * So each pixel counts by its chroma — how far it sits from grey in absolute
 * terms, which only a colour both bright and saturated has — *cubed*. A
 * vivid red (chroma ~0.9) then outweighs muted skin (~0.3) about 27 to 1, so
 * a title one twenty-seventh the size of a face still wins. Greys, blacks and
 * whites have almost no chroma and fall out on their own. Only a poster with
 * no vivid pixel at all gets no accent, and the sidebar keeps the app's own.
 *
 * Reading pixels needs the image to be CORS-clean, which movie:// already is:
 * it sends `Access-Control-Allow-Origin` for the volume boost.
 */
export interface PosterAccent {
  accent: string;
  contrast: string;
}

/**
 * Large enough that a title or a small glow survives the downscale: shrunk
 * further, a thin red line averages into the black around it and reads as
 * dark brown. Still only 6,144 pixels, a fraction of a millisecond.
 */
const SAMPLE_W = 64;
const SAMPLE_H = 96;
const HUE_BINS = 24;
/** Below this a pixel is grey, black or white, whatever its nominal hue. */
const MIN_CHROMA = 0.18;
/** A pixel this vivid counts as a real accent… */
const VIVID_CHROMA = 0.35;
/**
 * …and a poster needs this share of them — about eight pixels of the
 * sample — to have one. Low on purpose: Godzilla Minus One is grey except
 * for one small orange glow, and that glow is the colour to take. One or two
 * stray pixels are compression noise, not a colour, so it is not zero.
 */
const MIN_VIVID_SHARE = 0.0013;

const cache = new Map<string, PosterAccent | null>();

/** Typed arrays are zero-filled; this says so to an indexed-access check. */
const at = (array: ArrayLike<number>, index: number): number => array[index] ?? 0;

function extract(image: HTMLImageElement): PosterAccent | null {
  const canvas = document.createElement('canvas');
  canvas.width = SAMPLE_W;
  canvas.height = SAMPLE_H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(image, 0, 0, SAMPLE_W, SAMPLE_H);
  const { data } = ctx.getImageData(0, 0, SAMPLE_W, SAMPLE_H);

  const weight = new Float64Array(HUE_BINS);
  const red = new Float64Array(HUE_BINS);
  const green = new Float64Array(HUE_BINS);
  const blue = new Float64Array(HUE_BINS);
  let vivid = 0;

  for (let i = 0; i < data.length; i += 4) {
    const r = at(data, i);
    const g = at(data, i + 1);
    const b = at(data, i + 2);
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const chroma = (max - min) / 255;
    if (chroma < MIN_CHROMA) continue;
    if (chroma >= VIVID_CHROMA) vivid++;

    const hue = hueOf(r, g, b, max, min);
    const bin = Math.floor((hue / 360) * HUE_BINS) % HUE_BINS;
    // Cubed: the brightest, purest colour wins over a larger muted one.
    const w = chroma * chroma * chroma;
    weight[bin] = at(weight, bin) + w;
    red[bin] = at(red, bin) + r * w;
    green[bin] = at(green, bin) + g * w;
    blue[bin] = at(blue, bin) + b * w;
  }

  if (vivid < MIN_VIVID_SHARE * SAMPLE_W * SAMPLE_H) return null;

  // A hue that straddles a bin edge splits its weight in two; scoring each
  // bin with half its neighbours keeps it from losing to a smaller, tidier one.
  let best = 0;
  let bestScore = -1;
  for (let bin = 0; bin < HUE_BINS; bin++) {
    const score =
      at(weight, bin) +
      0.5 * (at(weight, (bin + HUE_BINS - 1) % HUE_BINS) + at(weight, (bin + 1) % HUE_BINS));
    if (score > bestScore) {
      bestScore = score;
      best = bin;
    }
  }

  let w = 0;
  let r = 0;
  let g = 0;
  let b = 0;
  for (const bin of [best - 1, best, best + 1]) {
    const k = (bin + HUE_BINS) % HUE_BINS;
    w += at(weight, k);
    r += at(red, k);
    g += at(green, k);
    b += at(blue, k);
  }
  const mean = [r / w, g / w, b / w] as const;
  const max = Math.max(...mean);
  const min = Math.min(...mean);
  const hue = Math.round(hueOf(mean[0], mean[1], mean[2], max, min));
  const lightness = (max + min) / 510;
  const saturation =
    max === min ? 0 : (max - min) / 255 / (1 - Math.abs(2 * lightness - 1));

  // The poster's hue, not its exact shade: a deep crimson would vanish on
  // the dark page and a pale one would not hold white text's opposite. One
  // lightness for every film keeps the button and the text equally legible.
  const s = Math.round(Math.min(0.85, Math.max(0.5, saturation)) * 100);
  return {
    accent: `hsl(${hue} ${s}% 60%)`,
    contrast: `hsl(${hue} 40% 9%)`
  };
}

function hueOf(r: number, g: number, b: number, max: number, min: number): number {
  const d = max - min;
  if (d === 0) return 0;
  let h: number;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

/**
 * The accent for a poster URL, or null while it loads, when there is no
 * poster, or when the poster has no colour to speak of. Results are cached
 * for the session, so a film seen once colours its sidebar immediately.
 */
export function usePosterAccent(src: string | null): PosterAccent | null {
  const [loaded, setLoaded] = useState<{ src: string; accent: PosterAccent | null } | null>(null);

  useEffect(() => {
    if (!src || cache.has(src)) return;
    let cancelled = false;
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.decoding = 'async';
    const settle = (accent: PosterAccent | null): void => {
      cache.set(src, accent);
      if (!cancelled) setLoaded({ src, accent });
    };
    image.onload = () => {
      try {
        settle(extract(image));
      } catch {
        // A tainted canvas throws on read; no accent rather than no sidebar.
        settle(null);
      }
    };
    image.onerror = () => settle(null);
    image.src = src;
    return () => {
      cancelled = true;
    };
  }, [src]);

  if (!src) return null;
  if (cache.has(src)) return cache.get(src) ?? null;
  return loaded?.src === src ? loaded.accent : null;
}
