import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';

import { continueWatching } from '@shared/continue-watching';
import { toMovieUrl } from '@shared/media-url';
import { episodeLabel, remainingLabel } from '@renderer/lib/continue-labels';
import { displayTitle, displayYear, posterFor } from '@renderer/lib/selectors';
import { useOnClickOutside, useOnEscape } from '@renderer/lib/useDismiss';
import { useLibrary } from '@renderer/state/useLibrary';
import { useProfile } from '@renderer/state/useProfile';
import { useUi } from '@renderer/state/useUi';
import { Icon } from '@renderer/components/ui/Icon';
import { ScrollText } from '@renderer/components/ui/ScrollText';
import {
  ContinueMenu,
  type ContinueMenuTarget
} from '@renderer/components/ContinueWatching/ContinueMenu';
import styles from './ContinueDrawer.module.css';

const EASE = [0.16, 1, 0.3, 1] as const;

/**
 * The Continue Watching deck, reachable from the top bar once the stage has
 * scrolled away — so resuming something never means scrolling back to the top
 * of a long grid, or clearing a search to get there.
 *
 * The button only exists while the stage is out of view: with the stage on
 * screen it would be a second copy of the same thing a few pixels below.
 */
export function ContinueDrawer(): React.JSX.Element {
  const stageHidden = useUi((s) => s.continueHidden);
  const play = useUi((s) => s.play);
  const revealItem = useUi((s) => s.revealItem);
  const catalog = useLibrary((s) => s.catalog);
  const profileState = useProfile((s) => s.state);
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  /*
   * Right-click on a row: the stage's own menu, plus "Show details", since a
   * plain click here resumes rather than opening the sidebar. It used to be an
   * info button at the end of each row, which left the rows lopsided — a
   * column of buttons on the right and nothing to balance it on the left.
   */
  const [menu, setMenu] = useState<ContinueMenuTarget | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);

  const deck = useMemo(
    () => continueWatching(profileState?.watch ?? {}, catalog?.items ?? []),
    [profileState, catalog]
  );
  const available = stageHidden && deck.length > 0;

  // Scrolling back up to the stage takes the button away; the panel goes with it.
  useEffect(() => {
    if (!available) setOpen(false);
  }, [available]);

  // And the menu goes with the panel.
  useEffect(() => {
    if (!open) setMenu(null);
  }, [open]);

  /*
   * Not while the menu is up: a press outside the menu should dismiss the
   * menu and leave the panel, and Escape should step back one layer at a time.
   * The menu renders inside the anchor, so a click *on* it never counts as
   * outside the drawer.
   */
  useOnClickOutside(anchorRef, close, open && menu === null);
  useOnEscape(close, open && menu === null);

  return (
    <AnimatePresence initial={false}>
      {available && (
        <motion.div
          ref={anchorRef}
          className={styles.anchor}
          /*
           * Grows from nothing, so the search field slides over to make room
           * rather than jumping. The negative margin cancels the bar's flex gap
           * while collapsed, or an empty 12px would open up beside the field.
           */
          initial={{ width: 0, opacity: 0, marginRight: -12 }}
          animate={{ width: 'auto', opacity: 1, marginRight: 0 }}
          exit={{ width: 0, opacity: 0, marginRight: -12 }}
          transition={{ duration: 0.32, ease: EASE }}
        >
          <div className={styles.clip}>
            <button
              type="button"
              className={styles.trigger}
              aria-expanded={open}
              aria-haspopup="dialog"
              data-open={open}
              onClick={() => setOpen((value) => !value)}
            >
              <Icon name="history" size={16} />
              <span>Continue</span>
              <Icon name="chevron-down" size={14} className={styles.chevron} />
            </button>
          </div>

          <AnimatePresence>
            {open && (
              <motion.div
                className={styles.panel}
                role="dialog"
                aria-label="Continue watching"
                initial={{ opacity: 0, y: -8, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.98 }}
                transition={{ duration: 0.2, ease: EASE }}
              >
                <p className={styles.heading}>Continue watching</p>

                <ul className={styles.list}>
                  {deck.map((entry) => {
                    const { item, episode, progress } = entry;
                    const poster = posterFor(item, profileState);
                    const remaining = remainingLabel(entry);
                    const line = [
                      episodeLabel(entry) ?? displayYear(item),
                      remaining && `${remaining} left`
                    ]
                      .filter(Boolean)
                      .join('  ·  ');

                    return (
                      <li key={episode?.id ?? item.id} className={styles.row} data-scroll-host>
                        <button
                          type="button"
                          className={styles.resume}
                          aria-label={`Resume ${displayTitle(item)}`}
                          onClick={() => {
                            play(item.id, episode?.id);
                            close();
                          }}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            setMenu({
                              id: episode?.id ?? item.id,
                              itemId: item.id,
                              title: displayTitle(item),
                              x: e.clientX,
                              y: e.clientY
                            });
                          }}
                        >
                          <span className={styles.thumb}>
                            {poster && (
                              <img src={toMovieUrl(poster)} alt="" draggable={false} />
                            )}
                            <span className={styles.thumbPlay}>
                              <Icon name="play" size={14} />
                            </span>
                          </span>

                          <span className={styles.text}>
                            <ScrollText className={styles.title}>{displayTitle(item)}</ScrollText>
                            {line && <ScrollText className={styles.line}>{line}</ScrollText>}
                            <span className={styles.track}>
                              <span
                                className={styles.fill}
                                style={{ width: `${progress * 100}%` }}
                              />
                            </span>
                          </span>
                        </button>

                      </li>
                    );
                  })}
                </ul>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Beside the panel, not in it — see ContinueMenu.module.css. */}
          {menu && (
            <ContinueMenu
              target={menu}
              onClose={closeMenu}
              place="list"
              onDetails={() => {
                revealItem(menu.itemId);
                close();
              }}
            />
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
