// The pure decisions behind the History list, tested in Node (pages.test.ts).
//
// GET /payments answers one page at a time: up to `limit` payments, newest first, and a
// `nextCursor` that points at the next page (null on the last one). TanStack's
// useInfiniteQuery keeps the pages it has loaded as `{ pages, pageParams }`; this file turns
// that into the rows the list shows, merges a new read into the old one by version, and puts
// a fresh read of one payment into the loaded pages (applyPaymentToPages).
import type { Payment, PaymentPage, PaymentStatus } from '@mensa/api';
import { cents, mergeNewest, type Cents } from '@mensa/domain';
import type { InfiniteData } from '@tanstack/react-query';

/**
 * What one row of the list needs, and nothing more. The list keeps (and caches on the phone)
 * only these fields: no payer name, no items. Less to validate when the cache is read back,
 * and less personal data on the phone. The detail screen reads the full payment itself.
 */
export interface HistoryRow {
  id: string;
  status: PaymentStatus;
  amountCents: Cents;
  /** ISO 8601, when the payment was made. */
  createdAt: string;
  version: number;
  mensa: { name: string };
  /**
   * The server's own flag that this payment needs a person (e.g. `pending_too_long`). A
   * pending row with it is not polled: only the finance team can move it (see pending.ts).
   */
  needsAttention: boolean;
}

/** One page as the list keeps it. */
export interface HistoryPage {
  items: HistoryRow[];
  nextCursor: string | null;
}

/** The loaded pages, in TanStack's shape. The page param is the cursor (none for page 1). */
export type HistoryPages = InfiniteData<HistoryPage, string | undefined>;

/**
 * The server's payment, cut down to a row: a new object with only the fields we name.
 * cents() throws on a broken amount (3.4, -1); the read then fails and the list shows its
 * error: showing a wrong amount as money is worse than showing none.
 */
export function toHistoryRow(payment: Payment): HistoryRow {
  return {
    id: payment.id,
    status: payment.status,
    amountCents: cents(payment.amountCents),
    createdAt: payment.createdAt,
    version: payment.version,
    mensa: { name: payment.mensa.name },
    needsAttention: payment.needsAttention,
  };
}

export function toHistoryPage(page: PaymentPage): HistoryPage {
  return { items: page.items.map(toHistoryRow), nextCursor: page.nextCursor };
}

/**
 * All loaded pages as one list, in the server's order (newest first). A payment that shows up
 * twice is kept once, at its first place: the FlatList needs unique keys, and a payment made
 * while we were paging could in theory push a row from one page onto the next.
 */
export function flattenPages(pages: readonly HistoryPage[]): HistoryRow[] {
  const seen = new Set<string>();
  const rows: HistoryRow[] = [];
  for (const page of pages) {
    for (const row of page.items) {
      if (seen.has(row.id)) continue;
      seen.add(row.id);
      rows.push(row);
    }
  }
  return rows;
}

/**
 * Merges a new read of the pages into the one on screen, row by row: for each payment id the
 * higher `version` wins (mergeNewest). A refetch that brings an OLDER copy of a payment (a
 * stale read from a server replica that is behind) therefore never turns a "Confirmed" row
 * back into "Pending". The order, the pages and the cursors are the new read's: only the
 * content of a row can be kept from before, never its place.
 */
export function mergePages(previous: HistoryPages | undefined, next: HistoryPages): HistoryPages {
  if (previous === undefined) return next;
  const shown = new Map<string, HistoryRow>();
  for (const row of flattenPages(previous.pages)) shown.set(row.id, row);
  return {
    pageParams: next.pageParams,
    pages: next.pages.map((page) => ({
      nextCursor: page.nextCursor,
      items: page.items.map((row) => mergeNewest(shown.get(row.id), row)),
    })),
  };
}

/**
 * Puts a fresh read of ONE payment (GET /payments/{id}) into the loaded pages, so its row
 * shows the new status without reading the whole list again. The row keeps its place; its content is
 * the newer of the two (mergeNewest: higher version wins, so a late, older answer cannot turn
 * a confirmed row back into pending). A payment that is not loaded, an older read, or a read
 * that says the same as the row changes nothing: the very same object comes back, so the
 * caller can skip the cache write (History writes on every render of a poll's answer, and an
 * unconditional write would re-render the list, which writes again: a loop).
 */
export function applyPaymentToPages(
  pages: HistoryPages | undefined,
  payment: Payment,
): HistoryPages | undefined {
  if (pages === undefined) return undefined;
  const incoming = toHistoryRow(payment);
  const shown = flattenPages(pages.pages).find((row) => row.id === payment.id);
  if (shown === undefined || mergeNewest(shown, incoming) === shown || sameRow(shown, incoming)) {
    return pages;
  }
  return {
    pageParams: pages.pageParams,
    pages: pages.pages.map((page) => ({
      nextCursor: page.nextCursor,
      items: page.items.map((row) => (row.id === payment.id ? mergeNewest(row, incoming) : row)),
    })),
  };
}

/** True when two reads of a row show the same thing (the fields a later read can change). */
function sameRow(a: HistoryRow, b: HistoryRow): boolean {
  return (
    a.version === b.version &&
    a.status === b.status &&
    a.needsAttention === b.needsAttention &&
    a.amountCents === b.amountCents
  );
}
