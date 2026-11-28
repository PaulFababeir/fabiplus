import type { Episode, LibraryItem, WatchEntry } from './types.js';

/**
 * What plays after the episode that just ended.
 *
 * Pure, and apart from the player, because the interesting cases are all about
 * how a real release is laid out on disk rather than about video: seasons come
 * from folders, not from the provider, so their numbering has gaps and some of
 * them are not seasons at all.
 */

/**
 * The next episode in play order, or null when nothing follows.
 *
 * Within a season the scanner's order is authoritative — it puts numbered
 * episodes first and unnumbered ones last, which is the order a viewer expects.
 *
 * At a season boundary the roll-over is by season *number*, not folder
 * position: a "Specials" or "Unaired Pilot" folder sorts wherever the
 * filesystem put it, and finishing S01E03 must not drop the viewer into a
 * one-off pilot. For the same reason an unnumbered folder never rolls over at
 * all — there is no "next" after a special, only a guess.
 */
export function nextEpisode(item: LibraryItem, currentEpisodeId: string): Episode | null {
  const seasons = item.seasons ?? [];
  const season = seasons.find((s) => s.episodes.some((e) => e.id === currentEpisodeId));
  if (!season) return null;

  const at = season.episodes.findIndex((e) => e.id === currentEpisodeId);
  const withinSeason = season.episodes[at + 1];
  if (withinSeason) return withinSeason;

  const current = season.number;
  if (current === null) return null;

  const following = seasons
    .filter((s): s is typeof s & { number: number } => s.number !== null && s.number > current)
    .sort((a, b) => a.number - b.number);

  return following[0]?.episodes[0] ?? null;
}

/**
 * The episode a show's own play button starts — the poster in the grid or in
 * the sidebar, neither of which names an episode.
 *
 * Where you were, not where the show begins:
 *
 * - the most recently watched episode, if it is not finished;
 * - otherwise the one after it, so finishing S01E03 and pressing play on the
 *   poster starts S01E04;
 * - otherwise — nothing watched yet, the last episode finished, or a special
 *   with nothing after it — the first.
 *
 * "Most recent" rather than "first unwatched": people skip around, rewatch a
 * favourite, jump to the season they missed. The last thing touched is the
 * best evidence of what they want next.
 *
 * Before this existed the poster passed the show's own id, and the player fell
 * back to the show's stand-in file and treated it as a film — no episode
 * drawer, no next-episode, progress filed under the show.
 *
 * Null only for a show with no episodes, which the scanner never produces.
 */
export function episodeToPlay(
  item: LibraryItem,
  watch: Readonly<Record<string, WatchEntry>>
): Episode | null {
  const episodes = (item.seasons ?? []).flatMap((season) => season.episodes);
  const first = episodes[0] ?? null;
  if (first === null) return null;

  let latest: { episode: Episode; at: number; finished: boolean } | null = null;
  for (const episode of episodes) {
    const entry = watch[episode.id];
    if (!entry) continue;
    const at = Date.parse(entry.updatedAt);
    if (latest === null || at > latest.at) latest = { episode, at, finished: entry.finished };
  }

  if (latest === null) return first;
  if (!latest.finished) return latest.episode;
  return nextEpisode(item, latest.episode.id) ?? first;
}
