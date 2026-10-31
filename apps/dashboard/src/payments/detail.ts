// The pure decisions behind the payment detail page (/payments/:id), tested in Node
// (detail.test.ts): when to read the payment again, what each item line costs, which refund
// row a timeline event points at, and what a failed read means.
//
// The student app has the same polling rule (apps/student/src/history/detail.ts); it is
// written again here because apps never import from apps (ADR-001). The sentences for the
// history events are shared for real: eventLabelKey in @mensa/i18n.
import { isApiRequestError, pollDelayMs, type PaymentDetail, type Random } from '@mensa/api';
import { addCents, cents, type Cents } from '@mensa/domain';

/**
 * Coming back to a payment within 5 s shows the cache without a request; after that, a focus
 * of the window or a new visit reads it again (refetchOnWindowFocus stays on). Short, because
 * a refund can be added at the till at any moment, and finance opens a payment to see it now.
 */
export const DETAIL_STALE_MS = 5_000;

/** True while the server may still change this payment by itself: pending, or a refund out. */
export function detailIsSettling(detail: PaymentDetail): boolean {
  return (
    detail.status === 'pending' || detail.refunds.some((refund) => refund.status === 'pending')
  );
}

/**
 * The page's refetchInterval: while settling, the pay flow's poll timing (about 1 s, 2 s, 4 s,
 * then 5 s for good, with jitter: pollDelayMs); once nothing can change by itself, false, and
 * the page reads again only on focus or a new visit. `pollsSoFar`: reads finished since the
 * first (0 right after the first).
 */
export function detailPollMs(
  detail: PaymentDetail | undefined,
  pollsSoFar: number,
  random: Random = Math.random,
): number | false {
  if (detail === undefined || !detailIsSettling(detail)) return false;
  return pollDelayMs(Math.max(0, pollsSoFar) + 1, random);
}

/** One item line with its total: quantity × unit price, in whole cents. */
export interface ItemLine {
  item: PaymentDetail['items'][number];
  total: Cents;
}

export interface LineTotals {
  lines: ItemLine[];
  /** The lines added up. Shown only to compare with the server's amount, never as the total. */
  sum: Cents;
}

/**
 * Each line's total and their sum: the only arithmetic on the page. Integer cents, so
 * 2 × 170 is exactly 340. A fraction or a negative from the server throws (cents(), and the
 * quantity check): a wrong figure must not look like money.
 */
export function lineTotals(items: PaymentDetail['items']): LineTotals {
  let sum = cents(0);
  const lines = items.map((item) => {
    if (!Number.isSafeInteger(item.quantity) || item.quantity < 0) {
      throw new Error(`Not a whole quantity: ${item.quantity}`);
    }
    const total = cents(item.quantity * cents(item.unitPriceCents));
    sum = addCents(sum, total);
    return { item, total };
  });
  return { lines, sum };
}

/**
 * True when the lines add up to the amount the server charged. They should; when they do not
 * (a discount the spec does not describe, a price changed between ringing up and paying, a
 * bug), the page says so under the table instead of hiding it, and still shows the SERVER's
 * amount as the total: that is what the payer was charged and what refunds count against.
 */
export function linesMatchAmount(totals: LineTotals, amountCents: number): boolean {
  return totals.sum === amountCents;
}

/**
 * The id of a refund's row in the refunds table, the target of the timeline's links
 * ("#refund-ref_53a8…"). Refund ids are made of letters, digits and "_", so they are valid in
 * an id and in a URL fragment as they are.
 */
export function refundAnchorId(refundId: string): string {
  return `refund-${refundId}`;
}

/** What a failed read of one payment means for the page. */
export type DetailLoadError = 'notFound' | 'forbidden' | 'other';

/**
 * 404 and 403 get their own sentences: "no such payment" sends finance to check the id, "this
 * account may not see it" to check who is signed in. Everything else (offline, 5xx) is a
 * failed read with a retry, worded by loadErrorSentence.
 */
export function detailLoadError(error: unknown): DetailLoadError {
  if (!isApiRequestError(error) || error.failure.kind !== 'http') return 'other';
  switch (error.failure.problem.status) {
    case 404:
      return 'notFound';
    case 403:
      return 'forbidden';
    default:
      return 'other';
  }
}
