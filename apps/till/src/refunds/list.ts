// The pure decisions behind the refunds list, tested in Node (list.test.ts): which payments
// to ask for, what one row keeps, and how the loaded pages become one list.
//
// GET /payments answers one page at a time (newest first) with a `nextCursor` for the next
// page (null on the last). TanStack's useInfiniteQuery keeps the loaded pages as
// `{ pages, pageParams }`; the cursor is the page param, never part of the query key.
import type { Payment, PaymentFilters, PaymentPage, PriceGroup } from '@mensa/api';
import { cents, mergeNewest, type Cents } from '@mensa/domain';
import type { InfiniteData } from '@tanstack/react-query';
import { startOfTodayBerlin } from './berlinTime';

/**
 * 50 a page: the server's default. A busy till takes a few hundred payments a day, so the
 * first page covers the last hour or so of the rush, and the payment a customer comes back
 * about is almost always on it.
 */
export const PAGE_SIZE = 50;

/**
 * The filters for the list (without the cursor):
 * - no search: this till's CONFIRMED payments since Berlin midnight. Only confirmed payments
 *   can be refunded, and a refund is nearly always for a meal sold minutes ago.
 * - a search: this till's payments whose id, order id or payer id is (or starts with) the
 *   text, WITHOUT `status` and `from`: the customer may come back tomorrow with the payment
 *   id from their History, or about a payment still pending; the detail then says why it
 *   cannot be refunded instead of the list saying "nothing found".
 * `tillId` always: a cashier may only refund their own till's payments (403 otherwise), and
 * the server would answer other tills' payments with nothing anyway.
 */
export function refundsListFilters(tillId: string, search: string, nowMs: number): PaymentFilters {
  const q = search.trim();
  if (q === '') {
    return { tillId, status: 'confirmed', from: startOfTodayBerlin(nowMs), limit: PAGE_SIZE };
  }
  return { tillId, q, limit: PAGE_SIZE };
}

/** What one row shows, and nothing more. */
export interface RefundRow {
  id: string;
  status: Payment['status'];
  amountCents: Cents;
  priceGroup: PriceGroup;
  payerName: string;
  refundedAmountCents: Cents;
  pendingRefundAmountCents: Cents;
  /** ISO 8601, when the payment was made. */
  createdAt: string;
  version: number;
}

/** One loaded page, as the list keeps it. */
export interface RefundPage {
  items: RefundRow[];
  nextCursor: string | null;
}

/** The loaded pages, in TanStack's shape. The page param is the cursor (none for page 1). */
export type RefundPages = InfiniteData<RefundPage, string | undefined>;

/**
 * The server's payment cut down to a row. cents() throws on a broken amount (3.4, -1): the
 * read then fails and the list shows its error, instead of a wrong amount as money.
 */
export function toRefundRow(payment: Payment): RefundRow {
  return {
    id: payment.id,
    status: payment.status,
    amountCents: cents(payment.amountCents),
    priceGroup: payment.priceGroup,
    payerName: payment.payer.displayName,
    refundedAmountCents: cents(payment.refundedAmountCents),
    pendingRefundAmountCents: cents(payment.pendingRefundAmountCents),
    createdAt: payment.createdAt,
    version: payment.version,
  };
}

export function toRefundPage(page: PaymentPage): RefundPage {
  return { items: page.items.map(toRefundRow), nextCursor: page.nextCursor };
}

/**
 * All loaded pages as one list, in the server's order. A payment that shows up twice is kept
 * once, at its first place: a sale made while the cashier pages can push a row from one page
 * onto the next, and the FlatList needs unique keys.
 */
export function flattenRows(pages: readonly RefundPage[]): RefundRow[] {
  const seen = new Set<string>();
  const rows: RefundRow[] = [];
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
 * A new read of the pages merged into the one on screen, row by row: per payment the higher
 * `version` wins (mergeNewest). A refetch from a replica that lags therefore never takes a
 * refund back off a row ("1,50 € refunded" stays). Order, pages and cursors are the new read's.
 */
export function mergeRefundPages(
  previous: RefundPages | undefined,
  next: RefundPages,
): RefundPages {
  if (previous === undefined) return next;
  const shown = new Map<string, RefundRow>();
  for (const row of flattenRows(previous.pages)) shown.set(row.id, row);
  return {
    pageParams: next.pageParams,
    pages: next.pages.map((page) => ({
      nextCursor: page.nextCursor,
      items: page.items.map((row) => mergeNewest(shown.get(row.id), row)),
    })),
  };
}
