import type { LibraryItem, ProfileState, WatchEntry } from '@shared/types';

/**
 * Moves progress stored against a show onto the episode it was really about.
 *
 * Until 0.3.7 the grid's play button started a show by the show's own id. The
 * player fell back to the show's stand-in file — its first episode — and saved
 * the position under the show. The position is real, but nothing that plays
 * episodes ever looks there, and the Continue Watching card it produced
 * reopened the film player rather than the series one.
 *
 * The stand-in is matched by path rather than assumed to be the first episode,
 * so a later change to how the scanner chooses it cannot misfile anyone's
 * progress. If that episode already has an entry of its own, the newer of the
 * two wins: both describe the same file, so the later position is the true one.
 *
 * Apart from `profiles.ts` for the usual reason — that module reaches
 * `electron`, so no test could load it — and run beside `normalisePicks` with
 * the same guards, because this rewrites watch history, which cannot be
 * regenerated:
 *
 * - an empty catalog is a no-op, since nothing could be resolved against it;
 * - a show missing from the catalog keeps its entry, since it is usually on a
 *   drive that is not plugged in rather than gone;
 * - nothing to move returns null, so an untouched profile is never rewritten.
 */
export function normaliseShowProgress(
  state: ProfileState,
  items: readonly LibraryItem[]
): ProfileState | null {
  if (items.length === 0) return null;

  const shows = new Map(items.filter((item) => item.kind === 'series').map((item) => [item.id, item]));
  const watch: Record<string, WatchEntry> = { ...state.watch };
  let changed = false;

  for (const [id, entry] of Object.entries(state.watch)) {
    const show = shows.get(id);
    if (!show) continue;

    const episode = (show.seasons ?? [])
      .flatMap((season) => season.episodes)
      .find((candidate) => candidate.video.path === show.video.path);
    if (!episode) continue;

    const own = watch[episode.id];
    if (!own || Date.parse(entry.updatedAt) > Date.parse(own.updatedAt)) {
      watch[episode.id] = { ...entry, movieId: episode.id };
    }
    delete watch[id];
    changed = true;
  }

  return changed ? { ...state, watch } : null;
}
