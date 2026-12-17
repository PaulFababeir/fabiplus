import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';

import { continueWatching } from '@shared/continue-watching';
import { toMovieUrl } from '@shared/media-url';
import type { LibraryItem, ProfileState } from '@shared/types';
import { useFullBackdrop } from '@renderer/lib/useFullBackdrop';
import { backdropFor, displayTitle, displayYear, posterFor } from '@renderer/lib/selectors';
import { episodeLabel, remainingLabel } from '@renderer/lib/continue-labels';
import { useUi } from '@renderer/state/useUi';
import { Icon } from '@renderer/components/ui/Icon';
import { ContinueMenu, type ContinueMenuTarget } from './ContinueMenu';
import styles from './ContinueWatching.module.css';

/**
 * Poster cards on the right: the film currently on the plate, then the ones
 * queued behind it. Including the active poster gives the row an anchor, so
 * cycling reads as movement through a list rather than cards appearing from
 * nowhere.
 */
const QUEUE_SIZE = 3;

const EASE = [0.16, 1, 0.3, 1] as const;

interface ContinueWatchingProps {
  items: LibraryItem[];
  profileState: ProfileState | null;
}

/**
 * The active film's backdrop fills the stage and carries its title, remaining
 * time and a play button; the films queued behind it appear as posters on the
 * right. Cycling swaps all of it together.
 */
export function ContinueWatching({
  items,
  profileState
}: ContinueWatchingProps): React.JSX.Element | null {
  const play = useUi((s) => s.play);
  const revealItem = useUi((s) => s.revealItem);
  const setContinueHidden = useUi((s) => s.setContinueHidden);
  const [index, setIndex] = useState(0);

  /*
   * Right-click menu for one card. It used to end with "Show details"; a plain
   * click on the poster does that now, so the menu holds only what a click
   * cannot.
   */
  const [menu, setMenu] = useState<ContinueMenuTarget | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);

  const deck = continueWatching(profileState?.watch ?? {}, items);
  const total = deck.length;
  const stageRef = useRef<HTMLDivElement>(null);
  const hasStage = total > 0;

  /*
   * Tells the top bar when the stage has scrolled away, so its drawer button
   * can take over. "Away" is under a tenth visible rather than none at all: a
   * sliver of backdrop under the top bar offers nothing to click. Root is the
   * viewport, which still works inside the scrolling column because an
   * intersection is clipped by every scrolling ancestor on the way up.
   */
  useEffect(() => {
    const stage = stageRef.current;
    if (!hasStage || stage === null) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry) setContinueHidden(entry.intersectionRatio < 0.1);
      },
      { threshold: [0, 0.1] }
    );
    observer.observe(stage);
    return () => {
      observer.disconnect();
      // No stage, nothing to stand in for.
      setContinueHidden(false);
    };
  }, [hasStage, setContinueHidden]);

  /*
   * The stage is the largest backdrop in the app, so it wants the full size
   * more than anything else does. Resolved before the empty-deck return below,
   * because a hook cannot sit behind one.
   */
  const staged = total > 0 ? (deck[index % total]?.item ?? null) : null;
  useFullBackdrop(staged, profileState);

  // Keep the cursor valid when the deck shrinks — a film finished, or its
  // folder disappeared between rescans.
  useEffect(() => {
    if (total > 0 && index >= total) setIndex(0);
  }, [total, index]);

  const step = useCallback(
    (direction: -1 | 1) => {
      setIndex((current) => (current + direction + total) % total);
    },
    [total]
  );

  if (total === 0) return null;

  const active = deck[index % total];
  if (!active) return null;

  const { item, episode, progress } = active;
  const backdrop = backdropFor(item, profileState);
  const remaining = remainingLabel(active);

  // Starts at the active film so the row shows what is playing plus what is next.
  const queue = Array.from({ length: Math.min(QUEUE_SIZE, total) }, (_, offset) => ({
    entry: deck[(index + offset) % total]!,
    position: (index + offset) % total,
    isActive: offset === 0
  }));

  return (
    <section className={styles.section} aria-roledescription="carousel">
      <h2 className={styles.heading}>Continue watching</h2>

      <div className={styles.stage} ref={stageRef}>
        {/* Crossfaded rather than swapped, so cycling reads as a transition. */}
        <AnimatePresence initial={false}>
          {backdrop && (
            <motion.img
              key={backdrop}
              className={styles.backdrop}
              src={toMovieUrl(backdrop)}
              alt=""
              draggable={false}
              initial={{ opacity: 0, scale: 1.05 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.55, ease: EASE }}
            />
          )}
        </AnimatePresence>

        <div className={styles.scrim} />

        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            /* Keyed on what is being resumed, not the show — two episodes of
               one series are two cards and must animate between each other. */
            key={episode?.id ?? item.id}
            className={styles.info}
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.3, ease: EASE }}
          >
            <h3 className={styles.title} title={displayTitle(item)}>
              {displayTitle(item)}
            </h3>

            {episodeLabel(active) && <p className={styles.episode}>{episodeLabel(active)}</p>}

            <p className={styles.sub}>
              {[episode ? null : displayYear(item), remaining && `${remaining} left`]
                .filter(Boolean)
                .join('  ·  ')}
            </p>

            <div className={styles.progressTrack}>
              <motion.div
                className={styles.progressFill}
                initial={{ width: 0 }}
                animate={{ width: `${progress * 100}%` }}
                transition={{ duration: 0.5, ease: EASE }}
              />
            </div>

            <button
              type="button"
              className={styles.play}
              onClick={() => play(item.id, episode?.id)}
            >
              <Icon name="play" size={15} />
              Resume
            </button>
          </motion.div>
        </AnimatePresence>

        {queue.length > 0 && (
          <div className={styles.thumbs}>
            {/*
              `popLayout` takes leaving cards out of flow immediately, so the
              rest slide across cleanly instead of the newcomer appearing to
              crawl out from under its neighbour.
            */}
            <AnimatePresence initial={false} mode="popLayout">
              {queue.map(({ entry, position, isActive }) => {
              const poster = posterFor(entry.item, profileState);
              // What this card resumes. Two episodes of one show are two cards,
              // so the show's id is not unique enough to key them by.
              const resumeId = entry.episode?.id ?? entry.item.id;
              const label = [displayTitle(entry.item), episodeLabel(entry)]
                .filter(Boolean)
                .join(' — ');
              return (
                <motion.button
                  key={resumeId}
                  type="button"
                  className={styles.thumb}
                  data-active={isActive}
                  layout
                  // Cards drop in from above and fall away downward, so a new
                  // poster never looks like it is sliding out from beneath the
                  // one beside it.
                  initial={{ opacity: 0, y: -34, scale: 0.94 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 34, scale: 0.94 }}
                  transition={{ duration: 0.4, ease: EASE }}
                  aria-label={`${label} — details`}
                  aria-current={isActive}
                  /*
                   * A poster click puts the film on the stage *and* opens its
                   * details — and the grid scrolls to it and flags it, see
                   * `revealItem`. That used to take a right-click and "Show
                   * details". The pager arrows only move the stage: paging
                   * through what you are part-way through should not keep
                   * swapping the sidebar under you.
                   */
                  onClick={() => {
                    setIndex(position);
                    revealItem(entry.item.id);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setMenu({
                      id: resumeId,
                      itemId: entry.item.id,
                      title: label,
                      x: e.clientX,
                      y: e.clientY
                    });
                  }}
                >
                  {poster ? (
                    <img
                      className={styles.thumbImage}
                      src={toMovieUrl(poster)}
                      alt=""
                      draggable={false}
                    />
                  ) : (
                    <span className={styles.thumbFallback}>{displayTitle(entry.item)}</span>
                  )}

                  <span className={styles.thumbProgress}>
                    <span
                      className={styles.thumbProgressFill}
                      style={{ width: `${entry.progress * 100}%` }}
                    />
                  </span>
                </motion.button>
              );
              })}
            </AnimatePresence>
          </div>
        )}

        {total > 1 && (
          <div className={styles.nav}>
            <button
              type="button"
              className={styles.navButton}
              aria-label="Previous"
              onClick={() => step(-1)}
            >
              <Icon name="chevron-left" size={15} />
            </button>
            <button
              type="button"
              className={styles.navButton}
              aria-label="Next"
              onClick={() => step(1)}
            >
              <Icon name="chevron-right" size={15} />
            </button>
          </div>
        )}
      </div>

      {menu && <ContinueMenu target={menu} onClose={closeMenu} place="row" />}
    </section>
  );
}
