import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { Episode, LibraryItem, ProfileState, WatchEntry } from '@shared/types';
import { normaliseShowProgress } from './show-progress.js';

const path = (id: string): string => `D:/Series/Sherlock/S01/${id}.mkv`;

function episode(id: string): Episode {
  return { id, video: { path: path(id), size: 1, ext: 'mkv' } } as unknown as Episode;
}

/** A show whose stand-in file is `standIn`, as the scanner builds it. */
function show(id: string, standIn: string, episodes: string[]): LibraryItem {
  return {
    id,
    kind: 'series',
    video: { path: path(standIn), size: 1, ext: 'mkv' },
    seasons: [{ number: 1, label: 'Season 1', episodes: episodes.map(episode) }]
  } as unknown as LibraryItem;
}

function film(id: string): LibraryItem {
  return { id, kind: 'movie', video: { path: `D:/Movies/${id}.mp4` }, seasons: null } as unknown as LibraryItem;
}

function entry(id: string, day: number, positionSec = 1200): WatchEntry {
  return {
    movieId: id,
    positionSec,
    durationSec: 5280,
    updatedAt: `2026-01-${String(day).padStart(2, '0')}T00:00:00.000Z`,
    finished: false
  };
}

function state(watch: Record<string, WatchEntry>): ProfileState {
  return { schemaVersion: 3, profileId: 'p', watch, posterChoice: {}, backdropChoice: {} };
}

const sherlock = show('sherlock', 'ep1', ['ep1', 'ep2']);

describe('normaliseShowProgress', () => {
  it('moves a show-level entry onto the episode its stand-in file is', () => {
    const next = normaliseShowProgress(state({ sherlock: entry('sherlock', 3) }), [sherlock]);
    assert.equal(next?.watch['sherlock'], undefined);
    assert.equal(next?.watch['ep1']?.positionSec, 1200);
    assert.equal(next?.watch['ep1']?.movieId, 'ep1');
  });

  /** Matched by path, not assumed: a stand-in that is not the first episode. */
  it('follows the stand-in by path rather than assuming the first episode', () => {
    const odd = show('sherlock', 'ep2', ['ep1', 'ep2']);
    const next = normaliseShowProgress(state({ sherlock: entry('sherlock', 3) }), [odd]);
    assert.equal(next?.watch['ep2']?.positionSec, 1200);
    assert.equal(next?.watch['ep1'], undefined);
  });

  it('keeps the newer of the two when the episode has its own entry', () => {
    const newerLegacy = normaliseShowProgress(
      state({ sherlock: entry('sherlock', 9, 3000), ep1: entry('ep1', 2, 100) }),
      [sherlock]
    );
    assert.equal(newerLegacy?.watch['ep1']?.positionSec, 3000);

    const newerOwn = normaliseShowProgress(
      state({ sherlock: entry('sherlock', 2, 3000), ep1: entry('ep1', 9, 100) }),
      [sherlock]
    );
    assert.equal(newerOwn?.watch['ep1']?.positionSec, 100);
    assert.equal(newerOwn?.watch['sherlock'], undefined);
  });

  it('leaves every other entry exactly as it was', () => {
    const before = state({ sherlock: entry('sherlock', 3), ep2: entry('ep2', 4), heat: entry('heat', 5) });
    const next = normaliseShowProgress(before, [sherlock, film('heat')]);
    assert.deepEqual(next?.watch['ep2'], before.watch['ep2']);
    assert.deepEqual(next?.watch['heat'], before.watch['heat']);
  });

  it('never touches a film, even though its entry is keyed by its own id too', () => {
    assert.equal(normaliseShowProgress(state({ heat: entry('heat', 3) }), [film('heat')]), null);
  });

  /** Returning null is what lets the caller skip the write entirely. */
  it('returns null when there is nothing to move', () => {
    assert.equal(normaliseShowProgress(state({ ep1: entry('ep1', 3) }), [sherlock]), null);
  });

  /** The dangerous case: before a first scan nothing resolves. */
  it('does nothing at all against an empty catalog', () => {
    assert.equal(normaliseShowProgress(state({ sherlock: entry('sherlock', 3) }), []), null);
  });

  /** A show on an unplugged drive is missing from the catalog, not deleted. */
  it('leaves an entry for a show the catalog does not have', () => {
    assert.equal(normaliseShowProgress(state({ sherlock: entry('sherlock', 3) }), [film('heat')]), null);
  });

  it('leaves an entry whose stand-in matches no episode', () => {
    const orphan = show('sherlock', 'gone', ['ep1', 'ep2']);
    assert.equal(normaliseShowProgress(state({ sherlock: entry('sherlock', 3) }), [orphan]), null);
  });
});
