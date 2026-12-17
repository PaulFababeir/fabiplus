import { useEffect, useRef, useState } from 'react';

import { toMovieUrl } from '@shared/media-url';
import { progressOf } from '@shared/continue-watching';
import type { LibraryItem, ProfileState } from '@shared/types';
import { AUTO_ACCEPT } from '@shared/constants';
import { displayTitle, displayYear, playTarget, posterFor } from '@renderer/lib/selectors';
import { useUi } from '@renderer/state/useUi';
import { Icon } from '@renderer/components/ui/Icon';
import { rippleFrom } from '@renderer/lib/ripple';
import { SIDEBAR_SLIDE_MS } from '@renderer/lib/sidebar-motion';
import styles from './MovieGrid.module.css';

interface MovieGridProps {
  items: LibraryItem[];
  profileState: ProfileState | null;
}

/**
 * Calls `done` once `scroller` has stopped moving: a short wait for a scroll to
 * begin, then a quiet gap after the last scroll event. `scrollend` would be
 * neater but never fires when nothing needed scrolling, which is exactly when
 * the flag should appear straight away. Returns a cancel.
 */
function whenScrollSettles(scroller: HTMLElement, done: () => void): () => void {
  let timer = setTimeout(finish, 160);
  // A long smooth scroll still gets its flag, just not after it lands.
  const cap = setTimeout(finish, 1600);

  function finish(): void {
    cancel();
    done();
  }
  function onScroll(): void {
    clearTimeout(timer);
    timer = setTimeout(finish, 120);
  }
  function cancel(): void {
    clearTimeout(timer);
    clearTimeout(cap);
    scroller.removeEventListener('scroll', onScroll);
  }

  scroller.addEventListener('scroll', onScroll, { passive: true });
  return cancel;
}

/** Length of the card's lift, kept in step with `flag-lift` in the stylesheet. */
const FLAG_MS = 1300;

export function MovieGrid({ items, profileState }: MovieGridProps): React.JSX.Element {
  // Field by field, so an unrelated UI change — playback status once a minute,
  // the Continue drawer's visibility — does not redraw every card.
  const selectedId = useUi((s) => s.selectedId);
  const select = useUi((s) => s.select);
  const revealItem = useUi((s) => s.revealItem);
  const play = useUi((s) => s.play);
  const sidebarOpen = useUi((s) => s.sidebarOpen);
  const reveal = useUi((s) => s.reveal);
  const selectedRef = useRef<HTMLLIElement>(null);

  /*
   * The reveal last acted on. Starts at whatever is already in the store, so
   * remounting the grid — switching from Films to Shows and back — does not
   * replay a flag for a film chosen minutes ago.
   */
  const handledReveal = useRef(reveal?.n ?? 0);
  const wasOpen = useRef(sidebarOpen);
  const [flagged, setFlagged] = useState<{ id: string; n: number } | null>(null);

  // The lift is a CSS animation; this only takes the attribute off afterwards,
  // so the next flag on the same card starts it again.
  useEffect(() => {
    if (flagged === null) return;
    const timer = setTimeout(() => setFlagged(null), FLAG_MS);
    return () => clearTimeout(timer);
  }, [flagged]);

  /*
   * Keep the selected card on screen.
   *
   * Opening the sidebar narrows the content column, so the grid reflows to
   * fewer cards per row and everything after the newcomer shifts down. The film
   * you just clicked could end up below the fold — still selected, still
   * described in the sidebar, but scrolled out of reach of its own play button.
   *
   * `nearest` scrolls only when it actually has to, so a card already in view
   * does not jolt. The frame's delay is what lets the reflow finish first;
   * measuring in the same tick reads the old layout.
   *
   * A *revealed* film is also flagged once the scroll has landed: the card
   * lifts and a ripple crosses the dot field from it, so the eye has
   * something to find. One chosen outside the grid is centred, since the grid
   * is not where the user was looking. The ripple is measured from where the
   * card ends up, after the sidebar's reflow and the scroll — not where it
   * was clicked.
   */
  useEffect(() => {
    // Opening slides the sidebar in over SIDEBAR_SLIDE_MS, and the cards keep
    // reflowing until it lands — so measure after, not in the next frame.
    const opening = sidebarOpen && !wasOpen.current;
    wasOpen.current = sidebarOpen;
    if (selectedId === null) return;
    const revealing =
      reveal !== null && reveal.id === selectedId && reveal.n !== handledReveal.current;
    if (revealing) handledReveal.current = reveal.n;

    let cancelSettle = (): void => {};
    let frame = 0;
    const wait = setTimeout(() => {
      frame = requestAnimationFrame(() => {
        const card = selectedRef.current;
        if (!card) return;
        card.scrollIntoView({
          block: revealing && reveal.centre ? 'center' : 'nearest',
          behavior: 'smooth'
        });

        const scroller = card.closest('main');
        if (revealing && scroller) {
          cancelSettle = whenScrollSettles(scroller, () => {
            setFlagged({ id: selectedId, n: reveal.n });
            rippleFrom(card.querySelector(`.${styles.posterWrap}`) ?? card);
          });
        }
      });
    }, opening ? SIDEBAR_SLIDE_MS : 0);
    return () => {
      clearTimeout(wait);
      cancelAnimationFrame(frame);
      cancelSettle();
    };
  }, [selectedId, sidebarOpen, reveal]);

  if (items.length === 0) {
    return <p className={styles.empty}>Nothing here. Try a different genre or search.</p>;
  }

  return (
    <ul className={styles.grid}>
      {items.map((item) => {
        const poster = posterFor(item, profileState);
        const entry = profileState?.watch[item.id];
        const progress = entry && !entry.finished ? progressOf(entry) : 0;
        const needsReview =
          item.match !== null &&
          !item.match.correctedByUser &&
          item.match.confidence < AUTO_ACCEPT;

        return (
          <li key={item.id} ref={item.id === selectedId ? selectedRef : undefined}>
            <button
              type="button"
              className={styles.card}
              data-selected={item.id === selectedId}
              data-flagged={flagged?.id === item.id}
              onClick={() => revealItem(item.id, false)}
            >

              <div className={styles.posterWrap}>
                {poster ? (
                  <img className={styles.poster} src={toMovieUrl(poster)} alt="" loading="lazy" />
                ) : (
                  <span className={styles.placeholder}>{displayTitle(item)}</span>
                )}

                {needsReview && <span className={styles.reviewFlag}>CHECK</span>}

                <span className={styles.overlay}>
                  {/*
                    A nested <button> is invalid, so the play affordance is a
                    span that stops propagation and starts playback directly.
                  */}
                  <span
                    className={styles.playButton}
                    role="button"
                    tabIndex={-1}
                    aria-label={`Play ${displayTitle(item)}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      // A show plays the episode it should resume, in the series
                      // player. One with nothing to play opens its sidebar.
                      const target = playTarget(item, profileState);
                      if (target) play(target.id, target.episodeId);
                      else select(item.id);
                    }}
                  >
                    <Icon name="play" size={20} />
                  </span>
                </span>

                {progress > 0 && (
                  <span className={styles.progressTrack}>
                    <span className={styles.progressFill} style={{ width: `${progress * 100}%` }} />
                  </span>
                )}
              </div>

              <div className={styles.meta}>
                <div className={styles.title}>{displayTitle(item)}</div>
                <div className={styles.year}>{displayYear(item) ?? '—'}</div>
              </div>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
