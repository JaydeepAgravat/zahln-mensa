// Which pending payments in History are worth watching, tested in Node (pending.test.ts).
//
// "Pending" covers two very different cases:
// - fresh: the student paid a minute ago and the server is still checking. It usually decides
//   within seconds, so History reads that one payment again until it does.
// - old: pending for longer than checking ever takes, or flagged by the server itself
//   (`needsAttention`, e.g. `pending_too_long`). That is a case for the finance team; the phone
//   cannot move it, so reading it again every few seconds would only cost battery and data.
import type { HistoryRow } from './pages';

/**
 * How young a pending payment must be to count as fresh: 30 minutes. The server says checking
 * takes "usually seconds, sometimes minutes"; 30 minutes is far past "minutes", so a payment
 * this old will not settle while the student watches. Older ones the server flags itself as
 * `pending_too_long`, which is the real verdict; the cutoff only covers the time before that
 * flag is set (we do not know the server's threshold).
 */
export const FRESH_PENDING_MS = 30 * 60_000;

/** At most this many payments are read again at once (the newest fresh ones). */
export const MAX_FRESH_POLLS = 5;

/**
 * True for a payment the server is still checking and will likely decide soon.
 * `nowMs` must be server time (serverClock.now()): with the phone's clock a week off, every
 * payment would look old (no polls) or brand new (polls forever).
 * A createdAt that does not parse is not fresh: we cannot tell its age, and polling something
 * unknown forever is the worse mistake.
 */
export function isFreshPending(row: HistoryRow, nowMs: number): boolean {
  if (row.status !== 'pending' || row.needsAttention) return false;
  const age = nowMs - Date.parse(row.createdAt);
  // A payment "from the future" (server and phone a few seconds apart) is fresh too: age < 0.
  return age < FRESH_PENDING_MS;
}

/** The pending rows of the list, in list order (newest first), split into fresh and old. */
export function splitPending(
  rows: readonly HistoryRow[],
  nowMs: number,
): { fresh: HistoryRow[]; old: HistoryRow[] } {
  const fresh: HistoryRow[] = [];
  const old: HistoryRow[] = [];
  for (const row of rows) {
    if (row.status !== 'pending') continue;
    if (isFreshPending(row, nowMs)) fresh.push(row);
    else old.push(row);
  }
  return { fresh, old };
}

/**
 * The ids History reads again: the newest MAX_FRESH_POLLS fresh ones. A normal student has one;
 * the cap keeps an account with many stuck payments (a test account, a server bug) from
 * turning into a request storm. The rest are picked up by a pull to refresh.
 */
export function polledIds(fresh: readonly HistoryRow[]): string[] {
  return fresh.slice(0, MAX_FRESH_POLLS).map((row) => row.id);
}

/** Wait between reads of one fresh payment: 5 s, then 10 s, then 15 s from then on. */
const POLL_STEPS_MS = [5_000, 10_000, 15_000] as const;

/**
 * The refetchInterval of one fresh payment's read (PLAN 4.1: "5 s → 15 s backoff").
 * - Still pending: 5 s after the first read, 10 s after the next, 15 s from then on. The
 *   student has left the pay screen (which polls at 1 → 5 s); here nobody stands at the till,
 *   so a slower pace is enough, and the cap keeps "sometimes minutes" cheap.
 * - Confirmed or declined: false. The row then leaves the fresh list and its read is dropped
 *   anyway; false only stops a timer that would fire before that render.
 * - No answer yet (`undefined`: the first read failed, e.g. offline): keep the backoff, so the
 *   read is tried again instead of stopping for good.
 * Failed reads count as reads (`pollsSoFar`), so an outage also backs off to 15 s.
 * `pollsSoFar`: reads finished since the first (0 after the first).
 */
export function freshPollMs(
  status: HistoryRow['status'] | undefined,
  pollsSoFar: number,
): number | false {
  if (status === 'confirmed' || status === 'declined') return false;
  const step = Math.min(Math.max(0, pollsSoFar), POLL_STEPS_MS.length - 1);
  return POLL_STEPS_MS[step] ?? false;
}
