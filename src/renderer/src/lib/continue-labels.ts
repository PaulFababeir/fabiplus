import type { ContinueEntry } from '@shared/continue-watching';
import { runtimeLabel } from '@renderer/lib/selectors';

/*
 * Wording shared by the Continue Watching stage and the top bar's drawer, which
 * show the same deck and must describe each entry the same way.
 */

/**
 * "S01E03 · The Great Game", or null for a film.
 *
 * The show's title is already the headline, so this is what tells you which of
 * its forty episodes the card is actually offering to resume.
 */
export function episodeLabel({ item, episode }: ContinueEntry): string | null {
  if (episode === null) return null;

  const season = (item.seasons ?? []).find((s) => s.episodes.some((e) => e.id === episode.id));
  const number = episode.number === null ? null : String(episode.number).padStart(2, '0');
  const code =
    season?.number != null && number
      ? `S${String(season.number).padStart(2, '0')}E${number}`
      : (season?.label ?? null);

  return [code, episode.title].filter(Boolean).join('  ·  ') || null;
}

/**
 * Time left, preferring the provider's runtime and falling back to what the
 * player actually measured. An episode rarely has a runtime before its season
 * has been enriched, and the stored duration is exact anyway.
 */
export function remainingLabel({ item, episode, entry, progress }: ContinueEntry): string | null {
  const runtimeMin = episode ? episode.runtimeMin : (item.metadata?.runtimeMin ?? null);
  if (runtimeMin) return runtimeLabel(Math.round(runtimeMin * (1 - progress)));
  if (entry.durationSec > 0) {
    return runtimeLabel(Math.round((entry.durationSec - entry.positionSec) / 60));
  }
  return null;
}
