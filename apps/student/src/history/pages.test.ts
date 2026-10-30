import type { Payment } from '@mensa/api';
import { cents } from '@mensa/domain';
import { describe, expect, it } from 'vitest';
import {
  anyPending,
  flattenPages,
  historyPollMs,
  mergePages,
  stillCheckingCount,
  toHistoryRow,
  type HistoryPage,
  type HistoryPages,
  type HistoryRow,
} from './pages';

const row = (id: string, status: HistoryRow['status'] = 'confirmed', version = 2): HistoryRow => ({
  id,
  status,
  amountCents: cents(820),
  createdAt: '2026-10-30T08:36:49.274Z',
  version,
  mensa: { name: 'Mensa am Campus' },
});

const page = (items: HistoryRow[], nextCursor: string | null = null): HistoryPage => ({
  items,
  nextCursor,
});

const pages = (...list: HistoryPage[]): HistoryPages => ({
  pages: list,
  pageParams: list.map((_, index) => (index === 0 ? undefined : `cursor_${index}`)),
});

describe('toHistoryRow', () => {
  const payment = {
    id: 'pay_1',
    orderId: 'ord_1',
    status: 'pending',
    amountCents: 820,
    currency: 'EUR',
    priceGroup: 'student',
    mensa: { id: 'mensa_campus', name: 'Mensa am Campus' },
    till: { id: 'till_campus_1', name: 'Kasse 1' },
    payer: { id: 'usr_student', displayName: 'Test Student' },
    items: [],
    refundedAmountCents: 0,
    pendingRefundAmountCents: 0,
    refundableAmountCents: 0,
    needsAttention: false,
    attentionReasons: [],
    createdAt: '2026-10-30T08:36:49.274Z',
    updatedAt: '2026-10-30T08:36:49.274Z',
    version: 1,
  } satisfies Payment;

  it('keeps only the fields a row shows (no payer, no items)', () => {
    expect(toHistoryRow(payment)).toEqual({
      id: 'pay_1',
      status: 'pending',
      amountCents: 820,
      createdAt: '2026-10-30T08:36:49.274Z',
      version: 1,
      mensa: { name: 'Mensa am Campus' },
    });
  });

  it('refuses a broken amount instead of showing it as money', () => {
    expect(() => toHistoryRow({ ...payment, amountCents: 8.2 })).toThrow();
  });
});

describe('flattenPages', () => {
  it('lists every row of every page in order', () => {
    const rows = flattenPages([page([row('a'), row('b')], 'c1'), page([row('c')])]);
    expect(rows.map((r) => r.id)).toEqual(['a', 'b', 'c']);
  });

  it('keeps a payment that appears twice once, at its first place', () => {
    const rows = flattenPages([page([row('a'), row('b')], 'c1'), page([row('b'), row('c')])]);
    expect(rows.map((r) => r.id)).toEqual(['a', 'b', 'c']);
  });

  it('is empty for no pages', () => {
    expect(flattenPages([])).toEqual([]);
  });
});

describe('mergePages', () => {
  it('takes the new read when there was nothing before', () => {
    const next = pages(page([row('a')]));
    expect(mergePages(undefined, next)).toBe(next);
  });

  it('keeps the newer version when a refetch brings an older copy (stale read)', () => {
    const shown = row('a', 'confirmed', 2);
    const previous = pages(page([shown]));
    const merged = mergePages(previous, pages(page([row('a', 'pending', 1)])));
    // The very same object: TanStack and React see "unchanged" and do not re-render the row.
    expect(merged.pages[0]?.items[0]).toBe(shown);
  });

  it('takes a newer version', () => {
    const newer = row('a', 'confirmed', 2);
    const merged = mergePages(pages(page([row('a', 'pending', 1)])), pages(page([newer])));
    expect(merged.pages[0]?.items[0]).toBe(newer);
  });

  it('keeps the order, pages and cursors of the new read', () => {
    const previous = pages(page([row('b', 'confirmed', 3), row('a')], 'c1'), page([row('z')]));
    const next = pages(page([row('new'), row('b', 'pending', 1)], 'c9'), page([row('a')]));
    const merged = mergePages(previous, next);
    expect(merged.pageParams).toBe(next.pageParams);
    expect(merged.pages.map((p) => p.nextCursor)).toEqual(['c9', null]);
    expect(merged.pages.map((p) => p.items.map((r) => `${r.id}@${r.version}`))).toEqual([
      ['new@2', 'b@3'],
      ['a@2'],
    ]);
  });

  it('finds the older copy on another page (a row that moved pages)', () => {
    const shown = row('a', 'confirmed', 2);
    const previous = pages(page([row('x')], 'c1'), page([shown]));
    const merged = mergePages(previous, pages(page([row('a', 'pending', 1)])));
    expect(merged.pages[0]?.items[0]).toBe(shown);
  });
});

describe('anyPending', () => {
  it('is true when one row is pending', () => {
    expect(anyPending([row('a'), row('b', 'pending')])).toBe(true);
  });

  it('is false for final rows and for none', () => {
    expect(anyPending([row('a'), row('b', 'declined')])).toBe(false);
    expect(anyPending([])).toBe(false);
  });
});

describe('historyPollMs', () => {
  const pending = [row('a', 'pending')];

  it('backs off 5 s, 10 s, then stays at 15 s while a row is pending', () => {
    expect([0, 1, 2, 3, 10].map((polls) => historyPollMs(pending, polls))).toEqual([
      5_000, 10_000, 15_000, 15_000, 15_000,
    ]);
  });

  it('does not poll when nothing is pending', () => {
    expect(historyPollMs([row('a')], 0)).toBe(false);
    expect(historyPollMs([], 5)).toBe(false);
  });

  it('treats a negative count as the first poll', () => {
    expect(historyPollMs(pending, -1)).toBe(5_000);
  });
});

describe('stillCheckingCount', () => {
  it('counts the pending rows when there is no saved intent', () => {
    expect(stillCheckingCount([row('a', 'pending'), row('b'), row('c', 'pending')], null)).toBe(2);
  });

  it('does not count the intent twice when its payment is a pending row', () => {
    expect(stillCheckingCount([row('a', 'pending')], { paymentId: 'a' })).toBe(1);
  });

  it('does not count the intent when its payment is already final in the list', () => {
    expect(stillCheckingCount([row('a', 'confirmed')], { paymentId: 'a' })).toBe(0);
  });

  it('counts the intent when its payment id is unknown (lost answer)', () => {
    expect(stillCheckingCount([row('a')], {})).toBe(1);
  });

  it('counts the intent when its payment is not loaded', () => {
    expect(stillCheckingCount([row('a', 'pending')], { paymentId: 'b' })).toBe(2);
  });
});
