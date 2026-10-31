// The pure decisions behind the payment detail screen, tested in Node (detail.test.ts):
// how two reads of one payment are merged and how often to read again. Which text each
// history event gets is @mensa/i18n's eventLabelKey, shared with the dashboard (S9).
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
