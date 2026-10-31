import type { Payment } from '@mensa/api';
import { cents } from '@mensa/domain';
import { describe, expect, it } from 'vitest';
import {
  flattenRows,
  mergeRefundPages,
  PAGE_SIZE,
  refundsListFilters,
  toRefundPage,
  toRefundRow,
  type RefundPages,
  type RefundRow,
} from './list';

const NOW = Date.parse('2026-10-31T08:14:00Z');

describe('refundsListFilters', () => {
  it("no search: this till's confirmed payments since Berlin midnight, 50 a page", () => {
    expect(refundsListFilters('till_campus_1', '', NOW)).toEqual({
      tillId: 'till_campus_1',
      status: 'confirmed',
      from: '2026-10-31T00:00:00+01:00',
      limit: PAGE_SIZE,
    });
  });

  it('blank text counts as no search', () => {
    expect(refundsListFilters('till_campus_1', '   ', NOW)).toHaveProperty('status', 'confirmed');
  });

  it('a search drops status and from, keeps the till, trims the text', () => {
    expect(refundsListFilters('till_campus_1', ' pay_25e1 ', NOW)).toEqual({
      tillId: 'till_campus_1',
      q: 'pay_25e1',
      limit: PAGE_SIZE,
    });
  });

  it('the same day gives the same filters (a stable query key), the next day new ones', () => {
    const morning = refundsListFilters('t', '', Date.parse('2026-10-31T06:00:00Z'));
    const evening = refundsListFilters('t', '', Date.parse('2026-10-31T22:59:00Z'));
    const tomorrow = refundsListFilters('t', '', Date.parse('2026-10-31T23:00:00Z'));
    expect(evening).toEqual(morning);
    expect(tomorrow.from).toBe('2026-11-01T00:00:00+01:00');
  });
});

function payment(id: string, version = 2, refunded = 0): Payment {
  return {
    id,
    orderId: `ord_${id}`,
    status: 'confirmed',
    amountCents: 600,
    priceGroup: 'guest',
    payer: { id: 'u_guest', displayName: 'Test Guest' },
    refundedAmountCents: refunded,
    pendingRefundAmountCents: 0,
    refundableAmountCents: 600 - refunded,
    createdAt: '2026-10-31T08:01:47.739Z',
    version,
  } as unknown as Payment;
}

describe('toRefundRow', () => {
  it('keeps only what the row shows, money as Cents', () => {
    expect(toRefundRow(payment('pay_1', 3, 150))).toEqual({
      id: 'pay_1',
      status: 'confirmed',
      amountCents: 600,
      priceGroup: 'guest',
      payerName: 'Test Guest',
      refundedAmountCents: 150,
      pendingRefundAmountCents: 0,
      createdAt: '2026-10-31T08:01:47.739Z',
      version: 3,
    });
  });

  it('throws on a broken amount rather than showing it', () => {
    expect(() => toRefundRow({ ...payment('p'), amountCents: 3.4 })).toThrow();
  });

  it('a page keeps its cursor', () => {
    expect(toRefundPage({ items: [payment('a')], nextCursor: 'c2' }).nextCursor).toBe('c2');
  });
});

const row = (id: string, version = 2, refunded = 0): RefundRow =>
  toRefundRow(payment(id, version, refunded));

describe('flattenRows', () => {
  it('joins the pages in order and keeps a duplicate once, at its first place', () => {
    const rows = flattenRows([
      { items: [row('a'), row('b')], nextCursor: 'c' },
      { items: [row('b'), row('c')], nextCursor: null },
    ]);
    expect(rows.map((r) => r.id)).toEqual(['a', 'b', 'c']);
  });
});

describe('mergeRefundPages', () => {
  const pages = (rows: RefundRow[]): RefundPages => ({
    pages: [{ items: rows, nextCursor: null }],
    pageParams: [undefined],
  });

  it('takes the first read as it is', () => {
    const next = pages([row('a')]);
    expect(mergeRefundPages(undefined, next)).toBe(next);
  });

  it('never lets an older read take a refund back off a row', () => {
    const shown = pages([row('a', 4, 150)]);
    const stale = pages([row('a', 2, 0)]);
    expect(mergeRefundPages(shown, stale).pages[0]?.items[0]?.refundedAmountCents).toBe(cents(150));
  });

  it('takes a newer read, and the new order of rows', () => {
    const shown = pages([row('a', 2), row('b', 2)]);
    const next = pages([row('b', 2), row('a', 4, 600)]);
    const merged = mergeRefundPages(shown, next);
    expect(merged.pages[0]?.items.map((r) => [r.id, r.refundedAmountCents])).toEqual([
      ['b', 0],
      ['a', 600],
    ]);
  });
});
