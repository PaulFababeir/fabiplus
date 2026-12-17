/**
 * How long the sidebar takes to slide open or shut. The grid waits this long
 * before scrolling a newly selected card into view, because the content
 * column is still narrowing — and the cards reflowing — until it is done.
 *
 * `LibraryProgress.module.css` moves its card aside on the same duration and
 * curve, so the two travel together; change all three at once.
 */
export const SIDEBAR_SLIDE_MS = 560;

/**
 * Eases in as well as out. A curve that leaves at full speed makes the first
 * frame of the slide a jump; this one gathers pace, then settles long.
 */
export const SIDEBAR_EASE = [0.4, 0, 0.2, 1] as const;
