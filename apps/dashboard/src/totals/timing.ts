// How fresh the totals must be, by day. Pure, so the rule is tested and the page only spreads
// the result into useQuery.
//
// Today still changes: every confirmed payment and every completed refund moves the numbers.
// The page polls once a minute; TanStack Query pauses the interval while the tab is hidden
// (refetchIntervalInBackground is false by default; on the web its focus manager listens to
// `visibilitychange`) and refetches once when the tab comes back, if the data is stale.
// 30 s staleTime: coming back to the page or the tab within half a minute shows the cache
// without a request; later, one request.
//
// A past day is settled: payments count on the day they were made and refunds on the day they
// completed, so a refund today for yesterday's payment lands on today, not on yesterday. The
// day's numbers do not change, so they are fetched once and kept for the session (the cache
// lives in memory and is cleared on sign-out). The one way an old day still moves is a payment
// that was still pending on it and settles later; see the walk-through (S7, Q&A).

/** Today: poll every minute while the tab is visible. */
export const TODAY_REFETCH_MS = 60_000;
/** Today: a cached answer younger than this is shown without asking again. */
export const TODAY_STALE_MS = 30_000;

export interface TotalsQueryTiming {
  staleTime: number;
  refetchInterval: number | false;
}

export function totalsQueryTiming(date: string, today: string): TotalsQueryTiming {
  return date === today
    ? { staleTime: TODAY_STALE_MS, refetchInterval: TODAY_REFETCH_MS }
    : { staleTime: Infinity, refetchInterval: false };
}
