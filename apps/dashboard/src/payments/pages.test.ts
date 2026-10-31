import type { Payment, PaymentPage } from '@mensa/api';
import { describe, expect, it } from 'vitest';
import { flattenPages, mergePaymentPage, mergePaymentPages, type PaymentPages } from './pages';

/** A payment with only the fields these rules read; the rest is filler of the right type. */
function payment(id: string, version: number, status: Payment['status'] = 'confirmed'): Payment {
  return {
    id,
    orderId: `ord_${id}`,
    status,
    amountCents: 340,
    currency: 'EUR',
    priceGroup: 'student',
    mensa: { id: 'mensa_nord', name: 'Mensa Nord' },
    till: { id: 'till_nord_1', name: 'Kasse 1' },
    payer: { id: 'usr_student', displayName: 'Sam Student' },
    items: [],
    refundedAmountCents: 0,
    pendingRefundAmountCents: 0,
    refundableAmountCents: 340,
    needsAttention: false,
    attentionReasons: [],
    createdAt: '2026-10-28T11:00:00Z',
    updatedAt: '2026-10-28T11:00:00Z',
    version,
  };
}

const page = (items: Payment[], nextCursor: string | null = null): PaymentPage => ({
  items,
  nextCursor,
});

const pages = (...list: PaymentPage[]): PaymentPages => ({
  pages: list,
  pageParams: list.map((_, index) => (index === 0 ? undefined : `cursor_${index}`)),
});

describe('flattenPages', () => {
  it('keeps the server order across pages', () => {
    const rows = flattenPages([
      page([payment('a', 1), payment('b', 1)], 'c1'),
      page([payment('c', 1)]),
    ]);
    expect(rows.map((row) => row.id)).toEqual(['a', 'b', 'c']);
  });

  it('keeps a repeated boundary row once, at its first place', () => {
    const rows = flattenPages([
      page([payment('a', 1), payment('b', 1)], 'c1'),
      page([payment('b', 1), payment('c', 1)]),
    ]);
    expect(rows.map((row) => row.id)).toEqual(['a', 'b', 'c']);
  });

  it('is empty for no pages and for empty pages', () => {
    expect(flattenPages([])).toEqual([]);
    expect(flattenPages([page([])])).toEqual([]);
  });
});

describe('mergePaymentPage (one page, the attention list)', () => {
  it('takes the new read when there is nothing on screen', () => {
    const next = page([payment('a', 1)]);
    expect(mergePaymentPage(undefined, next)).toBe(next);
  });

  it('keeps the shown row when the new read of it is older', () => {
    const shown = payment('a', 3, 'confirmed');
    const merged = mergePaymentPage(page([shown]), page([payment('a', 2, 'pending')]));
    expect(merged.items[0]).toBe(shown);
  });

  it('takes a newer or equal version', () => {
    const newer = payment('a', 4);
    expect(mergePaymentPage(page([payment('a', 3)]), page([newer])).items[0]).toBe(newer);
    const equal = payment('a', 3, 'declined');
    expect(mergePaymentPage(page([payment('a', 3)]), page([equal])).items[0]).toBe(equal);
  });

  it('rows and order are the new read: a row that left the list stays gone', () => {
    const merged = mergePaymentPage(
      page([payment('a', 1), payment('b', 1)]),
      page([payment('c', 1), payment('b', 1)]),
    );
    expect(merged.items.map((row) => row.id)).toEqual(['c', 'b']);
  });

  it('keeps the new cursor', () => {
    expect(mergePaymentPage(page([], null), page([], 'next')).nextCursor).toBe('next');
  });
});

describe('mergePaymentPages (the search pages)', () => {
  it('takes the new read when there is nothing on screen', () => {
    const next = pages(page([payment('a', 1)]));
    expect(mergePaymentPages(undefined, next)).toBe(next);
  });

  it('never shows an older row, on any page', () => {
    const shownB = payment('b', 5, 'confirmed');
    const merged = mergePaymentPages(
      pages(page([payment('a', 1)], 'c1'), page([shownB])),
      pages(page([payment('a', 2)], 'c1'), page([payment('b', 4, 'pending')])),
    );
    expect(merged.pages[0]?.items[0]?.version).toBe(2);
    expect(merged.pages[1]?.items[0]).toBe(shownB);
  });

  it('a row that moved to another page keeps its newer copy', () => {
    const shown = payment('b', 3);
    const merged = mergePaymentPages(
      pages(page([payment('a', 1), shown], 'c1')),
      pages(page([payment('x', 1), payment('a', 1)], 'c1'), page([payment('b', 2)])),
    );
    expect(merged.pages[1]?.items[0]).toBe(shown);
  });

  it('pages, page params and cursors are the new read', () => {
    const next = pages(page([payment('a', 1)], 'c1'), page([payment('b', 1)], null));
    const merged = mergePaymentPages(pages(page([payment('a', 1)], 'old')), next);
    expect(merged.pageParams).toBe(next.pageParams);
    expect(merged.pages.map((p) => p.nextCursor)).toEqual(['c1', null]);
  });
});
