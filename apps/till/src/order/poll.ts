// How often the till reads an order (and, from S4's second commit, its payment) again, and how
// a read is stored. Pure, so Vitest checks the exact numbers in Node (poll.test.ts).
//
// Why polling and not a push channel: the API has no WebSocket or server-sent events; GET is
// all there is. A till watches one order at a time, so one small GET every few seconds is cheap.
import type { Order, Random } from '@mensa/api';
import { mergeNewest, type Versioned } from '@mensa/domain';
import { replaceEqualDeep } from '@tanstack/react-query';

/** The fast pace: a customer usually scans and pays within seconds of the code appearing. */
export const FAST_POLL_MS = 2000;
/** How many reads at the fast pace after each change of status (about the first 10 s). */
export const FAST_POLLS = 5;
/** The slow pace, for an order nobody pays at once (or a payment that takes minutes). */
export const SLOW_POLL_MS = 5000;
/** ± this share of the wait is random: 2 s is 1.6 to 2.4 s, 5 s is 4 to 6 s. */
export const JITTER = 0.2;

/**
 * The wait before the next read. `pollsSinceChange` counts the reads (answers and failures)
 * since the status last changed, so the pace is fast again whenever something happens: the
 * QR code appears (open), a payment starts (paying). Most news comes within seconds of a
 * change; after ten quiet seconds, every 5 s is enough and costs less than half the requests.
 *
 * Jitter: at the lunch rush many tills show a code at the same moments (the queue moves in
 * step), and with a fixed 2 s their polls would hit the server in lockstep, forever. A random
 * ± 20 % spreads them out. It is symmetric, so the average wait stays 2 s (or 5 s): the
 * cashier does not wait longer on average for "Paid".
 */
export function nextPollMs(pollsSinceChange: number, random: Random = Math.random): number {
  const base = pollsSinceChange < FAST_POLLS ? FAST_POLL_MS : SLOW_POLL_MS;
  return Math.round(base * (1 - JITTER + 2 * JITTER * random()));
}

/**
 * The order query's refetchInterval: the schedule above, or false once the order is paid or
 * expired. Those are final on the server, so the screen keeps the last answer and asks no
 * more. `undefined` (no answer yet: the first read failed) keeps polling, so a failed read is
 * tried again instead of stopping for good.
 */
export function orderPollMs(
  status: Order['status'] | undefined,
  pollsSinceChange: number,
  random: Random = Math.random,
): number | false {
  if (status === 'paid' || status === 'expired') return false;
  return nextPollMs(pollsSinceChange, random);
}

/** Where the current status began: its status and the read count at that moment. */
export interface StatusMark<S extends string> {
  status: S | undefined;
  at: number;
}

/**
 * Keeps the mark of the last change of status: a new mark when the status differs, else the
 * same one. `polls` is the query's read count (answers + failures). The reads since the change
 * are `polls - mark.at`, which nextPollMs turns into the fast or the slow pace.
 */
export function markStatus<S extends string>(
  mark: StatusMark<S>,
  status: S | undefined,
  polls: number,
): StatusMark<S> {
  return status === mark.status ? mark : { status, at: polls };
}

/** The part of a TanStack query that refetchInterval reads here. */
export interface PolledQuery<S extends string> {
  state: { data?: { status: S } | undefined; dataUpdateCount: number; errorUpdateCount: number };
}

// One mark per cached query, kept beside it and dropped with it: TanStack passes the same
// Query object to refetchInterval for as long as that cache entry lives, and a WeakMap lets
// the entry be garbage-collected when TanStack removes it. No React ref, so nothing here is
// read during render.
const marks = new WeakMap<object, StatusMark<string>>();

/**
 * Reads (answers + failures) of this query since its status last changed: what nextPollMs
 * needs. Called from refetchInterval, which TanStack runs after every read.
 */
export function pollsSinceChange<S extends string>(query: PolledQuery<S>): number {
  const polls = query.state.dataUpdateCount + query.state.errorUpdateCount;
  const before = marks.get(query) ?? { status: undefined, at: 0 };
  const mark = markStatus(before, query.state.data?.status, polls);
  marks.set(query, mark);
  return polls - mark.at;
}

/**
 * TanStack's structuralSharing for a versioned resource: the place where a stale read is
 * dropped. TanStack calls it with (what the cache holds, what the server just sent) before it
 * stores a read; what it returns is stored. mergeNewest keeps the current object when the new
 * one has a LOWER version (so a late "paying" never replaces "paid" on screen), and takes the
 * new one when its version is equal or higher. replaceEqualDeep (TanStack's default sharing)
 * then keeps unchanged parts as the same objects, so a poll that brings nothing new causes no
 * re-render. TanStack types the arguments as unknown; they are this query's own data.
 */
export function keepNewest<T extends Versioned>(oldData: unknown, newData: unknown): T {
  return replaceEqualDeep(
    oldData as T | undefined,
    mergeNewest(oldData as T | undefined, newData as T),
  );
}
