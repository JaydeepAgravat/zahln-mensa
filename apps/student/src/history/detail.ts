// The pure decisions behind the payment detail screen, tested in Node (detail.test.ts):
// how two reads of one payment are merged, how often to read again, and which text each
// history event gets.
import { pollDelayMs, type PaymentDetail, type Random } from '@mensa/api';
import { mergeNewest } from '@mensa/domain';

/**
 * Keeps the newer of two reads of the same payment (version). The payment's version grows with
 * every change, refunds included (a payment with one refund was version 4 live: created,
 * confirmed, refund requested, refund completed), so a stale read can never take back a
 * refund the screen already showed, nor turn "Confirmed" back into "Pending".
 */
export function mergeDetail(
  current: PaymentDetail | undefined,
  incoming: PaymentDetail,
): PaymentDetail {
  return mergeNewest(current, incoming);
}

/** True while the server may still change this payment by itself: checking, or a refund out. */
export function detailIsSettling(detail: PaymentDetail): boolean {
  return (
    detail.status === 'pending' || detail.refunds.some((refund) => refund.status === 'pending')
  );
}

/**
 * The detail's refetchInterval: while settling, the pay flow's poll timing (1 s, 2 s, 4 s,
 * then about 5 s, with jitter, see pollDelayMs); once nothing can change by itself, false.
 * One payment is a small read, so it may poll faster than the list (5 s → 15 s).
 * `pollsSoFar`: reads finished since the first (0 after the first).
 */
export function detailPollMs(
  detail: PaymentDetail | undefined,
  pollsSoFar: number,
  random: Random = Math.random,
): number | false {
  if (detail === undefined || !detailIsSettling(detail)) return false;
  return pollDelayMs(Math.max(0, pollsSoFar) + 1, random);
}

// One text per event kind the spec lists. `satisfies` makes TypeScript check that every kind
// in the schema has an entry; a kind added to the spec later fails the typecheck here.
const EVENT_KEYS = {
  payment_created: 'detail.event.payment_created',
  payment_confirmed: 'detail.event.payment_confirmed',
  payment_declined: 'detail.event.payment_declined',
  refund_requested: 'detail.event.refund_requested',
  refund_completed: 'detail.event.refund_completed',
  refund_failed: 'detail.event.refund_failed',
} as const satisfies Record<PaymentDetail['history'][number]['type'], string>;

export type EventLabelKey = (typeof EVENT_KEYS)[keyof typeof EVENT_KEYS];

/**
 * The translation key for a history event, or null for a kind this app version does not know.
 * The parameter is a plain string on purpose: the server may send a kind added after this
 * app was built, and the screen then shows the raw kind instead of crashing or hiding it.
 */
export function eventLabelKey(type: string): EventLabelKey | null {
  return Object.hasOwn(EVENT_KEYS, type) ? EVENT_KEYS[type as keyof typeof EVENT_KEYS] : null;
}
