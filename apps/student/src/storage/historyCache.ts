// The first page of History, kept on the phone (MMKV key `history.firstPage`), so the list
// appears at once when History opens, even offline, while a fresh read runs behind it
// ("stale-while-revalidate": show what we had, then replace it with what the server says).
//
// Only page 1: it holds the newest payments, which is what a student opens History for; the
// older pages load as they scroll, as before. Only the row fields (HistoryRow): no payer
// name and no items on disk.
//
// Plain TypeScript on the KeyValueStorage slice, so Vitest tests it in Node.
import type { PaymentStatus } from '@mensa/api';
import { cents } from '@mensa/domain';
import type { KeyValueStorage } from '@mensa/ui/storage';
import type { HistoryPage, HistoryRow } from '../history/pages';

/** The storage key of the cached first page. */
export const HISTORY_KEY = 'history.firstPage';

/**
 * What is stored. `owner` is the username that read it: the page is shown only to that user.
 * Sign-out clears it too (createSessionApi's onSignOut), but a start that cannot sign the old user
 * in again (offline) shows the start screen without a sign-out; another account picked there
 * must not see the previous user's payments, so `read` checks the owner as well.
 * `savedAt` (ms since 1970, phone time) becomes TanStack's dataUpdatedAt for this data.
 */
export interface CachedHistory {
  owner: string;
  savedAt: number;
  page: HistoryPage;
}

export interface HistoryCache {
  /** The cached page of this user, or null when there is none, it is another user's, or broken. */
  read(owner: string): { savedAt: number; page: HistoryPage } | null;
  /** Replaces the cached page. Synchronous, like every MMKV write. */
  write(owner: string, page: HistoryPage): void;
  clear(): void;
}

/** The HistoryCache on top of MMKV (or any KeyValueStorage). `now` is injectable for tests. */
export function mmkvHistoryCache(
  storage: KeyValueStorage,
  now: () => number = Date.now,
): HistoryCache {
  return {
    read: (owner) => {
      const cached = parseCachedHistory(storage.getString(HISTORY_KEY));
      if (cached === null || cached.owner !== owner) return null;
      return { savedAt: cached.savedAt, page: cached.page };
    },
    write: (owner, page) => {
      const value: CachedHistory = { owner, savedAt: now(), page };
      storage.set(HISTORY_KEY, JSON.stringify(value));
    },
    clear: () => {
      storage.remove(HISTORY_KEY);
    },
  };
}

const PAYMENT_STATUSES = [
  'pending',
  'confirmed',
  'declined',
] as const satisfies readonly PaymentStatus[];

/**
 * Reads the stored text back, checking every field the list uses, the same way as
 * parseSavedIntent. Anything else is null, and the list simply waits for the server. Why
 * strict: an unknown status could not be drawn (no chip for it), and a broken amount would be
 * shown as money. A cache that cannot be trusted is worth less than no cache.
 */
export function parseCachedHistory(text: string | undefined): CachedHistory | null {
  if (text === undefined) return null;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(value) || typeof value.owner !== 'string' || value.owner === '') return null;
  if (typeof value.savedAt !== 'number' || !Number.isFinite(value.savedAt)) return null;
  if (!isRecord(value.page) || !Array.isArray(value.page.items)) return null;
  const { nextCursor } = value.page;
  if (nextCursor !== null && typeof nextCursor !== 'string') return null;
  const items: HistoryRow[] = [];
  for (const item of value.page.items) {
    const row = parseRow(item);
    if (row === null) return null;
    items.push(row);
  }
  return { owner: value.owner, savedAt: value.savedAt, page: { items, nextCursor } };
}

function parseRow(value: unknown): HistoryRow | null {
  if (!isRecord(value) || !isRecord(value.mensa)) return null;
  const { id, status, amountCents, createdAt, version, needsAttention } = value;
  const name = value.mensa.name;
  if (typeof id !== 'string' || id === '') return null;
  const known = PAYMENT_STATUSES.find((candidate) => candidate === status);
  if (known === undefined) return null;
  if (typeof amountCents !== 'number' || !Number.isSafeInteger(amountCents) || amountCents < 0) {
    return null;
  }
  if (typeof createdAt !== 'string' || Number.isNaN(Date.parse(createdAt))) return null;
  if (typeof version !== 'number' || !Number.isSafeInteger(version)) return null;
  if (typeof name !== 'string') return null;
  // A page saved by an app version before this field existed has no needsAttention. Such a
  // cache is treated as broken (null), not filled with `false`: a guess would be wrong for a
  // flagged row, and the cost is one open of History without the instant cached page.
  if (typeof needsAttention !== 'boolean') return null;
  // cents() is the domain's only way to make Cents; the check above means it cannot throw.
  return {
    id,
    status: known,
    amountCents: cents(amountCents),
    createdAt,
    version,
    mensa: { name },
    needsAttention,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
