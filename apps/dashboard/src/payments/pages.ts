// The pure decisions behind the dashboard's payment lists, tested in Node (pages.test.ts): how
// loaded pages become one list of rows, and how a new read is merged into the one on screen.
//
// GET /payments answers one page at a time: up to `limit` payments, newest first, and a
// `nextCursor` that points just past the last row (null on the last page). It is a keyset
// cursor ("continue after this payment"), not an offset ("skip 50"): a payment that arrives
// while finance pages does not shift every later page by one. A boundary row can still show
// up twice in theory (a new read of page 1 after new payments arrived overlaps page 2 as it
// was loaded), so the flattened list drops repeated ids.
//
// The same idea as the student's History (apps/student/src/history/pages.ts) and the till's
// refunds list, written again here because apps never import from apps (ADR-001). Unlike the
// phone, the dashboard keeps whole Payment objects: the table shows most of their fields, and
// nothing is stored on disk.
import type { Payment, PaymentPage } from '@mensa/api';
import { mergeNewest } from '@mensa/domain';
import type { InfiniteData } from '@tanstack/react-query';

/** The loaded pages, in TanStack's shape. The page param is the cursor (none for page 1). */
export type PaymentPages = InfiniteData<PaymentPage, string | undefined>;

/**
 * All loaded pages as one list, in the server's order (newest first). A payment that shows up
 * twice is kept once, at its first place: React needs unique row keys, and a repeated row
 * would be counted twice in "50 shown".
 */
export function flattenPages(pages: readonly PaymentPage[]): Payment[] {
  const seen = new Set<string>();
  const rows: Payment[] = [];
  for (const page of pages) {
    for (const payment of page.items) {
      if (seen.has(payment.id)) continue;
      seen.add(payment.id);
      rows.push(payment);
    }
  }
  return rows;
}

/** Every payment of `pages` by id, the first copy of each (as flattenPages keeps it). */
function byId(pages: readonly PaymentPage[]): Map<string, Payment> {
  const shown = new Map<string, Payment>();
  for (const payment of flattenPages(pages)) shown.set(payment.id, payment);
  return shown;
}

/** One page of a new read with every row replaced by the newer of the two copies. */
function mergePage(shown: Map<string, Payment>, page: PaymentPage): PaymentPage {
  return {
    nextCursor: page.nextCursor,
    items: page.items.map((payment) => mergeNewest(shown.get(payment.id), payment)),
  };
}

/**
 * Merges a new read of ONE page (the attention list) into the one on screen, row by row: for
 * each payment id the higher `version` wins; equal versions take the new read (mergeNewest).
 * A poll answered by a server replica that lags therefore never turns a row back into an older
 * state (a refund that failed does not flip back to "pending too long"). Which rows there are,
 * and their order, is always the new read's: a payment that no longer needs attention leaves
 * the list.
 */
export function mergePaymentPage(
  previous: PaymentPage | undefined,
  next: PaymentPage,
): PaymentPage {
  if (previous === undefined) return next;
  return mergePage(byId([previous]), next);
}

/**
 * The same for the pages of an infinite query (the search): per payment id across ALL loaded
 * pages the higher version wins, so a refetch can never show an older row, even when the row
 * moved from one page to another. Pages, page params and cursors are the new read's; only the
 * content of a row can be kept from before, never its place.
 */
export function mergePaymentPages(
  previous: PaymentPages | undefined,
  next: PaymentPages,
): PaymentPages {
  if (previous === undefined) return next;
  const shown = byId(previous.pages);
  return { pageParams: next.pageParams, pages: next.pages.map((page) => mergePage(shown, page)) };
}
