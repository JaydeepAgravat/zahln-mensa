// The pure decisions behind the History list, tested in Node (pages.test.ts).
//
// GET /payments answers one page at a time: up to `limit` payments, newest first, and a
// `nextCursor` that points at the next page (null on the last one). TanStack's
// useInfiniteQuery keeps the pages it has loaded as `{ pages, pageParams }`; this file turns
// that into the rows the list shows, merges a new read into the old one by version, and says
// how often to read again while a payment is still being checked.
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

/** True while at least one loaded payment is still being checked by the server. */
export function anyPending(rows: readonly HistoryRow[]): boolean {
  return rows.some((row) => row.status === 'pending');
}

/** How long to wait between reads while something is pending: 5 s, then 10 s, then 15 s. */
const POLL_STEPS_MS = [5_000, 10_000, 15_000] as const;

/**
 * The list's refetchInterval (PLAN 4.1: "5 s → 15 s backoff until terminal").
 * - Nothing pending: false, no polling at all. Confirmed and declined never change again
 *   (refunds are on the detail screen), so reading them again would only cost battery.
 * - Something pending: 5 s after the first read, 10 s after the next, 15 s from then on.
 *   The server says checking "usually takes seconds, sometimes minutes": early reads catch
 *   the usual case quickly, the cap keeps a payment that takes minutes from draining the phone.
 * `pollsSoFar`: how many reads have finished since the first one (0 after the first).
 */
export function historyPollMs(rows: readonly HistoryRow[], pollsSoFar: number): number | false {
  if (!anyPending(rows)) return false;
  const step = Math.min(Math.max(0, pollsSoFar), POLL_STEPS_MS.length - 1);
  return POLL_STEPS_MS[step] ?? false;
}

/** The part of the saved pay intent the banner needs (see stillCheckingCount). */
export interface UnfinishedIntent {
  /** Known once the server answered the POST; unknown after a lost answer. */
  paymentId?: string;
}

/**
 * How many payments the banner says are "still being checked": every pending row, plus the
 * student's unfinished pay intent when the list does not already count it.
 * - The intent's payment is in the list and pending: already counted.
 * - It is in the list and final (confirmed/declined): the intent is finished, only the pay
 *   screen has not cleared it yet; not counted (the banner must not contradict a green row).
 * - Its id is unknown (the answer to the POST was lost) or not loaded yet: counted, because
 *   we do not know where it stands.
 */
export function stillCheckingCount(
  rows: readonly HistoryRow[],
  intent: UnfinishedIntent | null,
): number {
  const pending = rows.filter((row) => row.status === 'pending').length;
  if (intent === null) return pending;
  const listed =
    intent.paymentId === undefined ? undefined : rows.find((row) => row.id === intent.paymentId);
  return listed === undefined ? pending + 1 : pending;
}
