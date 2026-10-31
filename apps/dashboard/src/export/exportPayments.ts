// The CSV export's walk over every page of a search, tested with the fake fetch
// (exportPayments.test.ts).
//
// GET /payments answers up to 200 payments a page (the server's maximum) and a keyset
// `nextCursor`, null on the last page. "Search all" is about 30 pages. The walk:
// - Sequential, one request in flight. Each cursor comes from the page before, so pages cannot
//   be asked for in parallel anyway, and the server is "like production on a campus network":
//   one export must not crowd out the tills.
// - Through the shared client (`api.call`, `safe: true`): every page gets the 8 s time limit,
//   up to 3 attempts with backoff, and the silent re-login when the 5-minute token expires
//   during a long walk.
// - Not through TanStack Query: 30 pages × 200 payments would sit in the cache for nothing
//   after the file is saved, and the pages already on screen are not reused either: they may be
//   minutes old and stop at "Load more". The file is one fresh, complete walk.
// - All or nothing. A page that still fails after the retries stops the walk with that error,
//   and no file is made: finance reconciles with these files, and a file missing pages 17–30
//   looks exactly like a complete one. A clear "the export failed" is worth more.
import {
  ApiRequestError,
  type Api,
  type Payment,
  type PaymentFilters,
  type PaymentPage,
} from '@mensa/api';

/** The server's maximum page size: the fewest requests for a whole search. */
export const EXPORT_PAGE_SIZE = 200;

/** How far the walk is: pages read, distinct payments so far. */
export interface ExportProgress {
  pages: number;
  rows: number;
}

export interface ExportPaymentsOptions {
  api: Api;
  /** The submitted search (toPaymentFilters). Its `limit` and `cursor` are replaced. */
  filters: PaymentFilters;
  /** Cancel: the request in flight is aborted, and no further page is asked for. */
  signal: AbortSignal;
  /** Called after each page. */
  onProgress?: (progress: ExportProgress) => void;
}

/**
 * Every payment of the search, newest first, each id once. Rejects with the signal's reason
 * when cancelled, and with an ApiRequestError (its `failure` says what went wrong) when a page
 * fails after the client's retries.
 */
export async function exportPayments({
  api,
  filters,
  signal,
  onProgress,
}: ExportPaymentsOptions): Promise<Payment[]> {
  // A copy: the caller's filters stay as they were. The walk sets its own cursor per page.
  const query: PaymentFilters = { ...filters, limit: EXPORT_PAGE_SIZE };
  delete query.cursor;
  const seen = new Set<string>();
  const rows: Payment[] = [];
  let cursor: string | undefined;
  let pages = 0;

  do {
    signal.throwIfAborted();
    const params = cursor === undefined ? query : { ...query, cursor };
    const result = await api.call(
      (s) => api.raw.GET('/payments', { params: { query: params }, signal: s }),
      { safe: true, signal },
    );
    // The client reports a cancel as the failure 'aborted'; the caller gets its own reason.
    signal.throwIfAborted();
    if (!result.ok) throw new ApiRequestError(result.failure);

    const page: PaymentPage = result.data;
    pages += 1;
    // Pages of one keyset walk should not overlap. If the server's order ever had a tie at a
    // page boundary, a payment could come twice; the file keeps each id once, at its first
    // place, as flattenPages does on screen. A Set lookup per row costs nothing.
    for (const payment of page.items) {
      if (seen.has(payment.id)) continue;
      seen.add(payment.id);
      rows.push(payment);
    }
    onProgress?.({ pages, rows: rows.length });
    cursor = page.nextCursor ?? undefined;
  } while (cursor !== undefined);

  return rows;
}
