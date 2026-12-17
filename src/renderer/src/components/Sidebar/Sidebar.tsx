import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';

import { pickedIndex } from '@shared/artwork-pick';
import { toMovieUrl } from '@shared/media-url';
import { usePosterAccent } from '@renderer/lib/poster-accent';
import type { CastMember, LibraryItem, ProfileState } from '@shared/types';
import { AUTO_ACCEPT, TMDB_ATTRIBUTION } from '@shared/constants';
import {
  backdropFor,
  displayTitle,
  displayYear,
  playTarget,
  posterFor,
  runtimeLabel
} from '@renderer/lib/selectors';
import { useFullBackdrop } from '@renderer/lib/useFullBackdrop';
import { SIDEBAR_EASE, SIDEBAR_SLIDE_MS } from '@renderer/lib/sidebar-motion';
import { BackdropPicker } from '@renderer/components/Modal/BackdropPicker';
import { PosterPicker } from '@renderer/components/Modal/PosterPicker';
import { PosterLightbox } from './PosterLightbox';
import { useUi } from '@renderer/state/useUi';
import { Icon } from '@renderer/components/ui/Icon';
import { IconButton } from '@renderer/components/ui/IconButton';
import { LetterboxdMark } from '@renderer/components/ui/LetterboxdMark';
import { WatchSection } from './WatchSection';
import styles from './Sidebar.module.css';

type Tab = 'watch' | 'cast' | 'crew' | 'details' | 'genres';

const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'cast', label: 'CAST' },
  { id: 'crew', label: 'CREW' },
  { id: 'details', label: 'DETAILS' },
  { id: 'genres', label: 'GENRES' }
];

/** A show leads with its episodes; a film has none, so the tab is absent. */
function tabsFor(item: LibraryItem): Array<{ id: Tab; label: string }> {
  return item.kind === 'series' ? [{ id: 'watch', label: 'WATCH' }, ...TABS] : TABS;
}

const CAST_PREVIEW = 12;

interface SidebarProps {
  item: LibraryItem | null;
  profileState: ProfileState | null;
}

/** Full-bleed backdrop layer, rendered behind the grid rather than over it. */
export function BackdropLayer({
  item,
  profileState
}: {
  item: LibraryItem | null;
  profileState: ProfileState | null;
}): React.JSX.Element {
  // Showing a backdrop is what earns it a full-size copy — a pick made in an
  // earlier session never passes back through the picker.
  useFullBackdrop(item, profileState);
  const backdrop = item ? backdropFor(item, profileState) : null;
  return (
    <div className={styles.backdropLayer} data-visible={backdrop !== null} aria-hidden="true">
      {backdrop && <img className={styles.backdropImage} src={toMovieUrl(backdrop)} alt="" />}
      <div className={styles.backdropFade} />
    </div>
  );
}

/**
 * The sidebar's slot in the layout, which is what opens and closes.
 *
 * Its width animates from nothing to the panel's, and the panel inside is
 * pinned to the slot's right edge — so the panel slides in from the right
 * while the content column narrows in step beside it, and slides back out the
 * same way. Translating the panel instead would leave the grid to jump to its
 * new width in one frame, which is the jolt this replaces. `auto` rather than
 * the token, because `--sidebar-width` is a clamp() motion cannot interpolate
 * — and once open, `auto` follows the token as the window resizes.
 */
export function Sidebar({ item, profileState }: SidebarProps): React.JSX.Element {
  const sidebarOpen = useUi((s) => s.sidebarOpen);

  return (
    <AnimatePresence initial={false}>
      {item && sidebarOpen && (
        <motion.div
          key="sidebar"
          className={styles.slot}
          initial={{ width: 0 }}
          animate={{ width: 'auto' }}
          exit={{ width: 0 }}
          transition={{ duration: SIDEBAR_SLIDE_MS / 1000, ease: SIDEBAR_EASE }}
        >
          <SidebarPanel item={item} profileState={profileState} />
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** How long one film's details take to fade out before the next replaces them. */
const FADE_OUT_MS = 120;

function SidebarPanel({
  item: latest,
  profileState
}: {
  item: LibraryItem;
  profileState: ProfileState | null;
}): React.JSX.Element {
  const { select, setRematchOpen, play } = useUi();
  const panelRef = useRef<HTMLElement>(null);

  /*
   * Choosing another film fades this one out, swaps, and fades the next one
   * in — rather than every line of text changing in place. The panel keeps
   * showing the old film until the fade has finished, then jumps to the top
   * while nothing is visible, so the new one starts at its poster rather than
   * wherever the last was left. A timer and CSS transitions rather than
   * AnimatePresence `mode="wait"`: if an exit never reports finishing, that
   * mode holds the old film on screen for good, where a timer always swaps.
   */
  const [shown, setShown] = useState(latest);
  const leaving = shown.id !== latest.id;
  useEffect(() => {
    if (!leaving) return;
    const swap = setTimeout(() => {
      setShown(latest);
      panelRef.current?.scrollTo({ top: 0 });
    }, FADE_OUT_MS);
    return () => clearTimeout(swap);
  }, [leaving, latest]);
  // The same film may still change under us — a refetch, a new poster pick —
  // so once the fade is done, read the live item rather than the snapshot.
  const item = leaving ? shown : latest;
  const [tab, setTab] = useState<Tab>('cast');
  const tabs = tabsFor(item);

  /*
   * Open on the first tab of whatever was just selected. A show leads with its
   * episodes, so landing on CAST buries the thing the sidebar is for; keeping
   * the previous tab also risks showing WATCH for a film that has none.
   */
  useEffect(() => {
    setTab(tabs[0]?.id ?? 'cast');
    // Only on a change of title — switching tabs by hand must stick.
  }, [item.id]);

  const activeTab = tabs.some((t) => t.id === tab) ? tab : (tabs[0]?.id ?? 'cast');
  const [showAllCast, setShowAllCast] = useState(false);
  const [picking, setPicking] = useState(false);
  const [pickingBackdrop, setPickingBackdrop] = useState(false);
  const [posterHidden, setPosterHidden] = useState(false);
  const [enlarged, setEnlarged] = useState(false);
  const [revealMissing, setRevealMissing] = useState(false);

  // A missing file is a fact about one film; the next starts fresh, and the
  // message steps back after a moment so the button can be tried again.
  useEffect(() => setRevealMissing(false), [item.id]);
  useEffect(() => {
    if (!revealMissing) return;
    const timer = setTimeout(() => setRevealMissing(false), 2500);
    return () => clearTimeout(timer);
  }, [revealMissing]);

  const poster = posterFor(item, profileState);
  // Experimental: the panel's accent is the poster's dominant colour. Set on
  // the panel, so everything inside that reads --accent follows the film.
  const posterAccent = usePosterAccent(poster ? toMovieUrl(poster) : null);
  const target = playTarget(item, profileState);
  const posters = item.metadata?.posters ?? [];
  // The pickers highlight by position, so the stored pick is resolved here.
  const chosenIndex = pickedIndex(posters, profileState?.posterChoice[item.id]);
  const backdrops = item.metadata?.backdrops ?? [];
  const chosenBackdrop = pickedIndex(backdrops, profileState?.backdropChoice[item.id]);

  const meta = item.metadata;
  const director = meta?.crew.find((c) => c.job === 'Director')?.name ?? null;
  const runtime = runtimeLabel(meta?.runtimeMin ?? null);
  const needsReview =
    item.match !== null && !item.match.correctedByUser && item.match.confidence < AUTO_ACCEPT;

  return (
    <aside
      className={styles.panel}
      ref={panelRef}
      style={
        posterAccent
          ? ({
              '--accent': posterAccent.accent,
              '--accent-contrast': posterAccent.contrast
            } as React.CSSProperties)
          : undefined
      }
    >
      <IconButton
        icon="close"
        label="Close details"
        onArtwork
        className={styles.close}
        onClick={() => select(null)}
      />

      <div className={styles.content} data-leaving={leaving}>
        {/*
          The frame keeps its box when hidden — only its contents go. Collapsing
          it would pull the title and synopsis up over the backdrop, which is the
          very thing hiding the poster is meant to reveal.
        */}
        <div className={styles.posterBlock}>
          <div className={styles.posterFrame} data-hidden={posterHidden}>
            {posterHidden ? (
              <button
                type="button"
                className={styles.showPoster}
                onClick={() => setPosterHidden(false)}
              >
                <Icon name="maximize" size={12} />
                Show poster
              </button>
            ) : (
              <>
                {poster && <img className={styles.posterImage} src={toMovieUrl(poster)} alt="" />}

                {/*
                  Shows too, now. It used to be films only, because a show's button
                  would have started `LibraryItem.video` — a stand-in for the first
                  episode — in the film player, with progress filed under the show.
                  `playTarget` picks the episode to resume instead, the same one
                  the grid's button picks, and it opens in the series player.
                */}
                {target && (
                  <button
                    type="button"
                    className={styles.posterPlay}
                    aria-label={`Play ${displayTitle(item)}`}
                    onClick={() => play(target.id, target.episodeId)}
                  >
                    <Icon name="play" size={22} />
                  </button>
                )}

                <div className={styles.posterTools}>
                  <button
                    type="button"
                    className={styles.posterTool}
                    aria-label="Enlarge poster"
                    onClick={() => setEnlarged(true)}
                  >
                    <Icon name="maximize" size={15} />
                  </button>
                  {backdrops.length > 1 && (
                    <button
                      type="button"
                      className={styles.posterTool}
                      aria-label="Choose the backdrop"
                      onClick={() => setPickingBackdrop(true)}
                    >
                      <Icon name="image" size={15} />
                    </button>
                  )}
                  <button
                    type="button"
                    className={styles.posterTool}
                    aria-label="Hide poster to reveal the backdrop"
                    onClick={() => setPosterHidden(true)}
                  >
                    <Icon name="eye-off" size={15} />
                  </button>
                </div>

                {posters.length > 0 && (
                  <button type="button" className={styles.swap} onClick={() => setPicking((v) => !v)}>
                    <Icon name="swap" size={12} />
                    {posters.length > 1 ? `Change poster (${posters.length})` : 'Poster options'}
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        <div className={styles.header}>
          <h2 className={styles.title}>
            {displayTitle(item)}
            <span className={styles.year}>{displayYear(item) ?? ''}</span>
          </h2>
          <div className={styles.metaLine}>
            {[director && `Directed by ${director}`, runtime, meta?.rating ? `★ ${meta.rating.toFixed(1)}` : null]
              .filter(Boolean)
              .join('  ·  ')}
          </div>
        </div>

        {meta?.tagline && <p className={styles.tagline}>{meta.tagline}</p>}
        {meta?.overview && <p className={styles.overview}>{meta.overview}</p>}

        {needsReview && (
          <p className={styles.reviewNotice}>
            This match wasn&apos;t confident. If it&apos;s the wrong film, pick the right one below.
          </p>
        )}

        {meta && (
          <>
            <div className={styles.tabs}>
              {tabs.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  className={styles.tab}
                  data-active={activeTab === entry.id}
                  onClick={() => setTab(entry.id)}
                >
                  {entry.label}
                </button>
              ))}
            </div>

            <div className={styles.tabBody}>
              {activeTab === 'watch' && <WatchSection item={item} profileState={profileState} />}

              {activeTab === 'cast' && (
                <>
                  <div className={styles.chips}>
                    {(showAllCast ? meta.cast : meta.cast.slice(0, CAST_PREVIEW)).map((person) => (
                      <CastChip key={`${person.name}-${person.order}`} person={person} />
                    ))}
                  </div>
                  {meta.cast.length > CAST_PREVIEW && (
                    <button
                      type="button"
                      className={styles.moreButton}
                      onClick={() => setShowAllCast((v) => !v)}
                    >
                      {showAllCast ? 'Show less' : `Show all ${meta.cast.length}…`}
                    </button>
                  )}
                </>
              )}

              {activeTab === 'crew' && (
                <div className={styles.chips}>
                  {meta.crew.map((person, i) => (
                    <span key={`${person.name}-${person.job}-${i}`} className={styles.chip}>
                      {person.name} <span className={styles.chipRole}>{person.job}</span>
                    </span>
                  ))}
                </div>
              )}

              {activeTab === 'details' && (
                <div>
                  <Detail label="Original title" value={meta.originalTitle} />
                  <Detail label="Released" value={meta.releaseDate} />
                  <Detail label="Runtime" value={runtime} />
                  <Detail label="Rating" value={meta.rating ? `${meta.rating.toFixed(1)} / 10` : null} />
                  <Detail label="Quality" value={item.parsed.tags.resolution} />
                  <Detail label="Source" value={item.parsed.tags.source} />
                  <Detail label="Codec" value={item.parsed.tags.codec} />
                  <Detail
                    label="Subtitles"
                    value={
                      item.subtitles.length > 0
                        ? item.subtitles.map((s) => s.label).join(', ')
                        : 'None found'
                    }
                  />
                  <Detail label="Size" value={`${(item.video.size / 1e9).toFixed(2)} GB`} />
                  <Detail label="Folder" value={item.folderName} />
                </div>
              )}

              {activeTab === 'genres' && (
                <div className={styles.chips}>
                  {meta.genres.map((genre) => (
                    <span key={genre} className={styles.chip}>
                      {genre}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </>
        )}

        <div className={styles.footer}>
          {/*
            Letterboxd has no television, so this is films only — and it needs a
            TMDB id, since the link goes through Letterboxd's `/tmdb/` redirect
            rather than a slug guessed from the title.
          */}
          <div className={styles.footerActions}>
            {item.kind === 'movie' && meta?.providerId === 'tmdb' && (
              <button
                type="button"
                className={styles.letterboxd}
                onClick={() => void window.api.openLetterboxd(meta.remoteId)}
              >
                <LetterboxdMark height={12} />
                View on Letterboxd
              </button>
            )}

            {/*
              Opens Explorer on the file itself, for moving it, adding a
              subtitle by hand, or opening it in another player. Says so
              when the file is gone rather than doing nothing — usually a
              drive that is not plugged in.
            */}
            <button
              type="button"
              className={styles.revealButton}
              data-missing={revealMissing}
              onClick={() =>
                void window.api
                  .revealInFolder(item.id)
                  .then((found) => {
                    if (!found) setRevealMissing(true);
                  })
                  .catch(() => setRevealMissing(true))
              }
            >
              <Icon name="folder" size={14} />
              {revealMissing ? 'File not found' : 'Show in folder'}
            </button>
          </div>

          <button
            type="button"
            className={styles.rematchLink}
            onClick={() => setRematchOpen(true, item.id)}
          >
            Wrong film or details? Search again
          </button>
          <p style={{ margin: '10px 0 0' }}>{TMDB_ATTRIBUTION}</p>
        </div>
      </div>

      {/* Outside the fade: dialogs, which must not inherit its opacity. */}
      {picking && (
        <PosterPicker item={item} chosenIndex={chosenIndex} onClose={() => setPicking(false)} />
      )}

      {pickingBackdrop && (
        <BackdropPicker
          item={item}
          chosenIndex={chosenBackdrop}
          onClose={() => setPickingBackdrop(false)}
        />
      )}

      {enlarged && poster && (
        <PosterLightbox src={toMovieUrl(poster)} onClose={() => setEnlarged(false)} />
      )}
    </aside>
  );
}

/** Milliseconds of travel per pixel, plus a fixed pause at each end. */
const SCROLL_MS_PER_PX = 14;
const SCROLL_BASE_MS = 1100;

/**
 * One cast chip, which swaps the actor for the character on hover.
 *
 * The chip is sized by the **actor** and never changes width. An earlier
 * version stacked both names in one grid cell so the box fitted the longer of
 * the two, which kept the size stable but left every chip padded out to a width
 * its visible text did not explain — a row of ragged gaps. Here the character
 * is clipped instead, and scrolls horizontally if it does not fit, so the grid
 * stays even and nothing moves when a pointer crosses it.
 *
 * The overrun cannot be known in CSS — it is the difference between two
 * measured widths — so it is read once on hover and handed to the animation as
 * a custom property. Chips whose character already fits simply cross-fade.
 *
 * No `title`: a native tooltip would arrive a second after the fade had already
 * said the same thing, on top of it. Both names stay in the accessibility tree.
 */
function CastChip({ person }: { person: CastMember }): React.JSX.Element {
  const character = person.character.trim();
  const viewportRef = useRef<HTMLSpanElement>(null);
  const characterRef = useRef<HTMLSpanElement>(null);
  const [shift, setShift] = useState(0);

  const measure = useCallback(() => {
    const viewport = viewportRef.current;
    const name = characterRef.current;
    if (!viewport || !name) return;
    // Measured on hover rather than on mount: the sidebar is laid out before
    // fonts settle, and a stale number would scroll to the wrong place.
    setShift(Math.max(0, Math.round(name.scrollWidth - viewport.clientWidth)));
  }, []);

  if (character === '') return <span className={styles.chip}>{person.name}</span>;

  return (
    <span
      className={styles.chip}
      data-swaps="true"
      data-scrolls={shift > 0}
      onMouseEnter={measure}
      onFocus={measure}
      tabIndex={0}
      style={
        {
          '--chip-shift': `${-shift}px`,
          '--chip-scroll-ms': `${SCROLL_BASE_MS + shift * SCROLL_MS_PER_PX}ms`
        } as React.CSSProperties
      }
    >
      <span className={styles.chipViewport} ref={viewportRef}>
        <span className={styles.chipActor}>{person.name}</span>
        <span className={styles.chipCharacter} ref={characterRef}>
          {character}
        </span>
      </span>
    </span>
  );
}

function Detail({ label, value }: { label: string; value: string | null }): React.JSX.Element | null {
  if (!value) return null;
  return (
    <div className={styles.detailRow}>
      <span className={styles.detailKey}>{label}</span>
      <span className={styles.detailValue}>{value}</span>
    </div>
  );
}
