// What the totals page decides about an answer, apart from React: is the day empty, should the
// live region speak, which sentence explains a failure. Pure, so Vitest checks each rule.
//
// The numbers themselves are never computed here. Gross, refunded, net and pending are the
// server's: it defines the day (Europe/Berlin), which payment counts on which day, and how a
// refund for an older payment is booked. A sum in the browser could only disagree with the
// report finance reconciles against.
import { isApiRequestError, type DailyTotals } from '@mensa/api';

/**
 * True when nothing happened on the day: no confirmed payment, no pending one and no refund.
 * A day with only a refund (for an older payment) is not empty: its net is negative.
 */
export function isEmptyDay(totals: DailyTotals): boolean {
  return totals.paymentCount === 0 && totals.pendingCount === 0 && totals.refundedCents === 0;
}

/** One answer the page has shown: the day and the data object. */
export interface ShownTotals {
  date: string;
  data: DailyTotals;
}

/**
 * Whether the live region should say "Updated at HH:MM": only when the numbers of the SAME day
 * changed. Not on the first answer (the page just appeared), not on a switch to another day
 * (the heading says which day), and not on a poll that brought the same numbers.
 *
 * Comparing references is enough: TanStack Query's structural sharing gives back the very same
 * object when a refetch returns equal JSON, and a new object only when something differs.
 */
export function shouldAnnounceUpdate(previous: ShownTotals | null, next: ShownTotals): boolean {
  return previous !== null && previous.date === next.date && previous.data !== next.data;
}

/** The sentence for a failed load. */
export type TotalsError =
  { kind: 'noAccess' } | { kind: 'offline' } | { kind: 'problem'; code: string };

/**
 * Maps a query error to a sentence. A 403 should not happen (only finance reaches the page),
 * but if the server's rules changed it would mean "this account may not see the report".
 * No answer at all (offline, our time limit) is "offline"; anything else names the code.
 */
export function totalsError(error: unknown): TotalsError {
  if (!isApiRequestError(error)) return { kind: 'problem', code: 'unknown' };
  const { failure } = error;
  switch (failure.kind) {
    case 'http':
      return failure.problem.status === 403
        ? { kind: 'noAccess' }
        : { kind: 'problem', code: failure.problem.code };
    case 'network':
    case 'timeout':
      return { kind: 'offline' };
    case 'aborted':
      return { kind: 'problem', code: 'aborted' };
  }
}
