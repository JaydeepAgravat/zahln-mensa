import type { Payment } from '@mensa/api';
import { cents } from '@mensa/domain';
import { describe, expect, it } from 'vitest';
import {
  applyPaymentToPages,
  flattenPages,
  mergePages,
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
  needsAttention: false,
});

const page = (items: HistoryRow[], nextCursor: string | null = null): HistoryPage => ({
  items,
  nextCursor,
});

const pages = (...list: HistoryPage[]): HistoryPages => ({
  pages: list,
  pageParams: list.map((_, index) => (index === 0 ? undefined : `cursor_${index}`)),
});

/** A payment as GET /payments sends it (the fields of the spec's Payment). */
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

describe('toHistoryRow', () => {
  it('keeps only the fields a row shows (no payer, no items)', () => {
    expect(toHistoryRow(payment)).toEqual({
      id: 'pay_1',
      status: 'pending',
      amountCents: 820,
      createdAt: '2026-10-30T08:36:49.274Z',
      version: 1,
      mensa: { name: 'Mensa am Campus' },
      needsAttention: false,
    });
  });

  it("keeps the server's needsAttention flag", () => {
    expect(toHistoryRow({ ...payment, needsAttention: true }).needsAttention).toBe(true);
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

describe('applyPaymentToPages', () => {
  const loaded = () =>
    pages(page([row('pay_0'), row('pay_1', 'pending', 1)], 'c1'), page([row('pay_9')]));

  it('replaces the row with a newer read, in its place, and leaves the rest alone', () => {
    const before = loaded();
    const after = applyPaymentToPages(before, { ...payment, status: 'confirmed', version: 2 });
    expect(after?.pages[0]?.items.map((r) => `${r.id}:${r.status}@${r.version}`)).toEqual([
      'pay_0:confirmed@2',
      'pay_1:confirmed@2',
    ]);
    // Untouched rows and pages keep their objects and cursors.
    expect(after?.pages[0]?.items[0]).toBe(before.pages[0]?.items[0]);
    expect(after?.pages[1]?.items[0]).toBe(before.pages[1]?.items[0]);
    expect(after?.pages.map((p) => p.nextCursor)).toEqual(['c1', null]);
    expect(after?.pageParams).toBe(before.pageParams);
  });

  it('keeps the row when the read is older (a late answer)', () => {
    const before = pages(page([row('pay_1', 'confirmed', 3)]));
    const after = applyPaymentToPages(before, { ...payment, status: 'pending', version: 1 });
    expect(after?.pages[0]?.items[0]).toBe(before.pages[0]?.items[0]);
  });

  it('takes a new needsAttention flag (the row then stops being polled)', () => {
    const after = applyPaymentToPages(loaded(), { ...payment, needsAttention: true, version: 2 });
    expect(after?.pages[0]?.items[1]?.needsAttention).toBe(true);
  });

  it('changes nothing for a read that says the same as the row (no cache write, no loop)', () => {
    const before = loaded();
    expect(applyPaymentToPages(before, payment)).toBe(before);
  });

  it('changes nothing for a payment that is not loaded', () => {
    const before = loaded();
    expect(applyPaymentToPages(before, { ...payment, id: 'pay_elsewhere' })).toBe(before);
  });

  it('changes nothing before the first page has loaded', () => {
    expect(applyPaymentToPages(undefined, payment)).toBeUndefined();
  });
});
