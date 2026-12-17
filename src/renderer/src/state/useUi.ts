import { create } from 'zustand';

import type { KindFilter, SortKey } from '@shared/types';

/**
 * Playback, mirrored out of the player so the Discord presence can be derived
 * from complete app state in one place. The player pushes this on play/pause
 * and roughly once a minute — not on every `timeupdate` tick, which would
 * re-render the shell several times a second.
 */
export interface PlaybackStatus {
  playing: boolean;
  positionSec: number;
  durationSec: number;
}

const IDLE_PLAYBACK: PlaybackStatus = { playing: false, positionSec: 0, durationSec: 0 };

interface UiStore {
  kind: KindFilter;
  search: string;
  genre: string | null;
  sort: SortKey;

  /** Film shown in the sidebar; null means nothing selected. */
  selectedId: string | null;
  /** The sidebar collapses on an empty-area click and reopens via the poster. */
  sidebarOpen: boolean;
  settingsOpen: boolean;
  rematchOpen: boolean;
  /**
   * When set, the re-match dialog shows only this film. Opening it from the
   * sidebar scopes it to what you are looking at; opening it from the review
   * banner leaves it null and lists everything outstanding.
   */
  rematchTargetId: string | null;
  /** Film or show currently in the player; null means the library view. */
  playingId: string | null;
  /**
   * Episode being played, when the item is a series. Held apart from
   * `playingId` so the show stays selected in the sidebar while one of its
   * episodes plays.
   */
  playingEpisodeId: string | null;
  /** Mirrors config.translucentBackground, driving the CSS veil. */
  translucent: boolean;
  playback: PlaybackStatus;
  /**
   * Bumped when the Discord settings change. The presence is only pushed when
   * its content differs, so without this, switching it on mid-session would
   * publish nothing until the user happened to select or play something.
   */
  presenceEpoch: number;
  /**
   * A film the grid should scroll to and flag — a lift and a ripple across
   * the dot field — once its sidebar is open. `centre` is for a film chosen
   * outside the grid (the Continue Watching stage or its drawer), where a
   * sidebar opening is not much of a clue where in a long grid it sits; a
   * click in the grid itself only scrolls as far as it must. `n` makes a
   * second reveal of the same film a new event.
   */
  reveal: { id: string; n: number; centre: boolean } | null;
  /**
   * True while the Continue Watching stage is scrolled out of view. The top
   * bar's drawer button follows it, so the deck stays one click away anywhere
   * in the library without duplicating the stage while it is on screen.
   */
  continueHidden: boolean;

  setKind: (kind: KindFilter) => void;
  setSearch: (search: string) => void;
  setGenre: (genre: string | null) => void;
  setSort: (sort: SortKey) => void;
  select: (id: string | null) => void;
  /** Selects, then asks the grid to scroll to the film and flag it. */
  revealItem: (id: string, centre?: boolean) => void;
  setContinueHidden: (hidden: boolean) => void;
  setSidebarOpen: (open: boolean) => void;
  toggleSettings: () => void;
  setRematchOpen: (open: boolean, targetId?: string | null) => void;
  setTranslucent: (enabled: boolean) => void;
  setPlayback: (status: PlaybackStatus) => void;
  bumpPresence: () => void;
  play: (id: string, episodeId?: string) => void;
  stopPlaying: () => void;
}

export const useUi = create<UiStore>((set) => ({
  /*
   * `all`, not `movie`. Landing in a view that hides half the library made
   * shows look missing until you found the dropdown — and a filter that
   * exists to combine both is the honest default for a library holding
   * both.
   */
  kind: 'all',
  search: '',
  genre: null,
  sort: 'alphabetical',

  selectedId: null,
  sidebarOpen: false,
  settingsOpen: false,
  rematchOpen: false,
  rematchTargetId: null,
  playingId: null,
  playingEpisodeId: null,
  translucent: true,
  playback: IDLE_PLAYBACK,
  presenceEpoch: 0,
  reveal: null,
  continueHidden: false,

  setKind: (kind) => set({ kind, genre: null }),
  setSearch: (search) => set({ search }),
  setGenre: (genre) => set({ genre }),
  setSort: (sort) => set({ sort }),

  // Selecting a film always reveals the sidebar; that is the only way in.
  select: (selectedId) => set({ selectedId, sidebarOpen: selectedId !== null }),
  revealItem: (id, centre = true) =>
    set((s) => ({
      selectedId: id,
      sidebarOpen: true,
      reveal: { id, n: (s.reveal?.n ?? 0) + 1, centre }
    })),
  setContinueHidden: (continueHidden) => set({ continueHidden }),
  setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),
  toggleSettings: () => set((s) => ({ settingsOpen: !s.settingsOpen })),
  setRematchOpen: (rematchOpen, targetId = null) =>
    set({ rematchOpen, rematchTargetId: rematchOpen ? targetId : null }),

  setTranslucent: (translucent) => set({ translucent }),
  setPlayback: (playback) => set({ playback }),
  bumpPresence: () => set((s) => ({ presenceEpoch: s.presenceEpoch + 1 })),

  // Playing also selects, so returning to the library lands on that film.
  play: (id, episodeId) =>
    set({
      playingId: id,
      playingEpisodeId: episodeId ?? null,
      selectedId: id,
      // Open for films and shows alike, so leaving the player lands on what
      // was just watched: a show's episode list, a film's details. It is
      // opened here rather than on stop so the sidebar is already in place
      // behind the player, and the way back is not a slide in afterwards.
      sidebarOpen: true,
      playback: IDLE_PLAYBACK
    }),
  stopPlaying: () => set({ playingId: null, playingEpisodeId: null, playback: IDLE_PLAYBACK })
}));
