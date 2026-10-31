// The rules of the "needs attention" list, apart from React (attention.test.ts).
//
// The list is the server's judgement: GET /payments?needsAttention=true returns the payments
// it flags, each with its reasons (pending_too_long, refund_pending_too_long, refund_failed).
// The dashboard does not decide on its own what "too long" is: the limits live on the server,
// next to the data, and a second rule here could only disagree with it.
import type { PaymentFilters } from '@mensa/api';

/**
 * One page of up to 200 (the server's maximum), no paging. Today there are 9. If more than 200
 * payments ever need a person at once, that is a process problem (the till, the bank or
 * support is not working them off), not something "Load more" should hide; the page says so
 * and points to the search, where filters narrow it down.
 */
export const ATTENTION_FILTERS = {
  needsAttention: true,
  limit: 200,
} as const satisfies PaymentFilters;

/**
 * Every 15 seconds (PLAN 4.3) while the tab is visible: an attention list is for reacting, and
 * a payment that has just gone over the limit should appear without a reload. TanStack pauses
 * the interval while the tab is hidden and refetches once when it comes back, if stale.
 */
export const ATTENTION_REFETCH_MS = 15_000;
/** Coming back to the page within 10 s shows the cache without a request. */
export const ATTENTION_STALE_MS = 10_000;

/**
 * Whether the live region should say the count: only when it changed between two reads. Not
 * on the first read (the heading already says it) and not on a poll with the same count: a
 * sentence every 15 seconds that says nothing new teaches people to ignore it.
 */
export function shouldAnnounceCount(previous: number | null, next: number): boolean {
  return previous !== null && previous !== next;
}
