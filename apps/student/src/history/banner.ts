// What the banner on top of History says, tested in Node (banner.test.ts).
//
// One banner at most, picked in this order:
// 1. yourPayment: the phone still holds the student's own unfinished payment (the saved pay
//    intent). Tappable: it reopens the pay screen, which picks up where it left off.
// 2. freshPending: payments made minutes ago that the server is still checking. History reads
//    them again by itself, so the banner may say "this list updates by itself".
// 3. oldPending: payments pending for long (or flagged by the server). History does NOT read
//    them again, so the banner makes no promise; it says where to get help (the till).
// The first one that applies wins: the student's own payment matters most, and a promise
// ("updates by itself") must never be shown for rows we do not poll.
import type { HistoryRow } from './pages';

/** The part of the saved pay intent the banner needs. */
export interface UnfinishedIntent {
  /** Known once the server answered the POST; unknown after a lost answer. */
  paymentId?: string;
}

export type Banner =
  | { kind: 'none' }
  /** `count`: the fresh rows plus the intent's payment when it is not one of them. */
  | { kind: 'yourPayment'; count: number }
  | { kind: 'freshPending'; count: number }
  | { kind: 'oldPending'; count: number };

/**
 * The saved intent, or null when the list already shows its payment as final. Then the
 * payment is over and only the pay screen has not cleared the intent yet; a "still being
 * checked" banner would contradict the green (or red) row right below it.
 * An intent whose payment id is unknown (lost answer) or not loaded stays: we do not know
 * where it stands. Generic so the caller gets its own intent back (with the orderId the
 * banner opens).
 */
export function unfinishedIntent<T extends UnfinishedIntent>(
  rows: readonly HistoryRow[],
  intent: T | null,
): T | null {
  if (intent === null || intent.paymentId === undefined) return intent;
  const listed = rows.find((row) => row.id === intent.paymentId);
  return listed !== undefined && listed.status !== 'pending' ? null : intent;
}

/** The banner for the fresh and old pending rows (splitPending) and the unfinished intent. */
export function bannerFor(
  fresh: readonly HistoryRow[],
  old: readonly HistoryRow[],
  intent: UnfinishedIntent | null,
): Banner {
  if (intent !== null) {
    const counted = fresh.some((row) => row.id === intent.paymentId);
    return { kind: 'yourPayment', count: counted ? fresh.length : fresh.length + 1 };
  }
  if (fresh.length > 0) return { kind: 'freshPending', count: fresh.length };
  if (old.length > 0) return { kind: 'oldPending', count: old.length };
  return { kind: 'none' };
}
