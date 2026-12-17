import { useEffect, useState } from 'react';

/**
 * Most of the frame, as a share, that filling the window may trim. A 16:9
 * film in a maximised window — wider than 16:9 once the taskbar takes its
 * height — loses about 5% this way, half off the top and half off the bottom.
 */
const MAX_TRIM = 0.06;

/**
 * `cover` when the frame and the window are nearly the same shape, else
 * `contain`.
 *
 * Fitting a 16:9 frame inside a slightly wider window leaves a thin black bar
 * down each side, which reads as a fault rather than a choice — and proper
 * fullscreen, where the shapes match exactly, has none. Filling instead
 * trims a sliver from the top and bottom, and for a scope film released in a
 * 16:9 frame that sliver is the black baked into the picture anyway.
 *
 * Deliberately not bar detection that crops to the picture. Films change
 * shape — Project Hail Mary cuts between a 2.39 picture and full-frame IMAX
 * scenes — so a crop learned from one scene cuts the top and bottom off the
 * next, or has to undo itself mid-film and the picture jumps. This rule
 * depends only on the frame and the window, so it never changes in a scene
 * cut, and a frame truly the wrong shape for the window, 4:3 or a true 2.39
 * file, is still fitted whole.
 */
export function useFillWhenClose(
  videoRef: React.RefObject<HTMLVideoElement | null>
): 'cover' | 'contain' {
  const [fit, setFit] = useState<'cover' | 'contain'>('contain');

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const measure = (): void => {
      const { videoWidth, videoHeight, clientWidth, clientHeight } = video;
      if (!videoWidth || !videoHeight || !clientWidth || !clientHeight) return;
      const frame = videoWidth / videoHeight;
      const box = clientWidth / clientHeight;
      const trim = 1 - Math.min(frame, box) / Math.max(frame, box);
      setFit(trim > 0 && trim <= MAX_TRIM ? 'cover' : 'contain');
    };

    measure();
    // A new file can be a new shape, and the window can be resized at will.
    video.addEventListener('loadedmetadata', measure);
    video.addEventListener('resize', measure);
    const observer = new ResizeObserver(measure);
    observer.observe(video);
    return () => {
      video.removeEventListener('loadedmetadata', measure);
      video.removeEventListener('resize', measure);
      observer.disconnect();
    };
  }, [videoRef]);

  return fit;
}
