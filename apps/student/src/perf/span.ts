// The pure half of the performance marks: given the marks so far, which two belong together?
// No React Native here, so Vitest checks the rules in Node (marks.ts does the real calls).
//
// The rule, for a measure from `from` to `to` (optionally for one order id):
// take the marks with either name (and that id), in time order; the newest `to` is the end,
// and the mark right before it must be a `from`. So:
// - no `from` at all (a deep link without a scan): no measure, and nothing throws;
// - a `from` already used by an earlier `to` (scanned once, reviewed twice): no measure,
//   instead of a second, wrong number from the same start;
// - an old `from` of ANOTHER order (scanned A, then a deep link to B): ignored by the id.

/** The fields of a performance entry these rules read (react-native-performance's shape). */
export interface TimedMark {
  name: string;
  /** Milliseconds on the monotonic clock `performance.now()` counts on. */
  startTime: number;
  /** marks.ts stores the order id here: `{ id }`. */
  detail?: unknown;
}

/** The start and end of a measure, in the marks' own clock. */
export interface Span {
  start: number;
  end: number;
}

/** The order id a mark was made for, or undefined for an app-wide mark. */
export function idOf(entry: TimedMark): string | undefined {
  const detail = entry.detail;
  if (typeof detail !== 'object' || detail === null || !('id' in detail)) return undefined;
  return typeof detail.id === 'string' ? detail.id : undefined;
}

/** The marks named `from` or `to` (and made for `id`, when given), oldest first. */
function pairMarks(
  entries: readonly TimedMark[],
  from: string,
  to: string,
  id: string | undefined,
): TimedMark[] {
  return (
    entries
      .filter((e) => (e.name === from || e.name === to) && (id === undefined || idOf(e) === id))
      // A copy is sorted, never the caller's list. Native marks arrive late but carry their
      // own (earlier) time, so the order they were added in is not the order they happened in.
      .sort((a, b) => a.startTime - b.startTime)
  );
}

/** The span from `from` to the newest `to`, or null when the two do not pair up (see top). */
export function spanBetween(
  entries: readonly TimedMark[],
  from: string,
  to: string,
  id?: string,
): Span | null {
  const pair = pairMarks(entries, from, to, id);
  const endIndex = pair.findLastIndex((e) => e.name === to);
  // -1: no end yet; 0: an end with nothing before it.
  if (endIndex < 1) return null;
  const start = pair[endIndex - 1];
  const end = pair[endIndex];
  if (start?.name !== from || end === undefined) return null;
  return { start: start.startTime, end: end.startTime };
}

/**
 * True when a `from` is waiting for its `to`: the newest of the two marks is a `from`. The
 * pay screen asks this before it marks a result, so a result is marked once per confirm,
 * and never for a screen that opened on an order already paid (no confirm at all).
 */
export function isWaitingFor(
  entries: readonly TimedMark[],
  from: string,
  to: string,
  id?: string,
): boolean {
  return pairMarks(entries, from, to, id).at(-1)?.name === from;
}
