import { ApiRequestError, type PaymentDetail, type Refund } from '@mensa/api';
import { describe, expect, it } from 'vitest';
import {
  detailIsSettling,
  detailLoadError,
  detailPollMs,
  lineTotals,
  linesMatchAmount,
  refundAnchorId,
} from './detail';

const refund = (status: Refund['status']): Refund => ({
  id: 'ref_53a8d5679cca2b3d',
  paymentId: 'pay_a041d23932e74e74',
  amountCents: 150,
  currency: 'EUR',
  status,
  reason: 'Falsches Gericht',
  createdAt: '2026-10-31T08:29:35.562Z',
  updatedAt: '2026-10-31T08:29:39.142Z',
});

// pay_a041d23932e74e74 as the test server sends it, without refunds and history.
const detail = (change: Partial<PaymentDetail> = {}): PaymentDetail => ({
  id: 'pay_a041d23932e74e74',
  orderId: 'ord_0fb19712369d78b7',
  status: 'confirmed',
  amountCents: 600,
  currency: 'EUR',
  priceGroup: 'guest',
  mensa: { id: 'mensa_campus', name: 'Mensa am Campus' },
  till: { id: 'till_campus_1', name: 'Kasse 1' },
  payer: { id: 'usr_guest', displayName: 'Test Guest' },
  items: [
    {
      itemId: 'item_campus_coffee',
      name: { de: 'Kaffee', en: 'Coffee' },
      quantity: 2,
      unitPriceCents: 170,
    },
    {
      itemId: 'item_campus_soup',
      name: { de: 'Suppe des Tages', en: 'Soup of the day' },
      quantity: 1,
      unitPriceCents: 260,
    },
  ],
  refundedAmountCents: 0,
  pendingRefundAmountCents: 0,
  refundableAmountCents: 600,
  needsAttention: false,
  attentionReasons: [],
  createdAt: '2026-10-31T08:01:47.739Z',
  updatedAt: '2026-10-31T08:01:49.620Z',
  version: 2,
  refunds: [],
  history: [],
  ...change,
});

// The middle of pollDelayMs' jitter range: 0.5 → three quarters of the ceiling.
const half = () => 0.5;

describe('detailIsSettling', () => {
  it('is true while the payment is pending', () => {
    expect(detailIsSettling(detail({ status: 'pending' }))).toBe(true);
  });

  it('is true while any refund is pending', () => {
    expect(detailIsSettling(detail({ refunds: [refund('completed'), refund('pending')] }))).toBe(
      true,
    );
  });

  it('is false once everything is final, a failed refund included', () => {
    expect(detailIsSettling(detail())).toBe(false);
    expect(detailIsSettling(detail({ status: 'declined' }))).toBe(false);
    expect(detailIsSettling(detail({ refunds: [refund('completed'), refund('failed')] }))).toBe(
      false,
    );
  });
});

describe('detailPollMs', () => {
  it('polls about 1 s, 2 s, 4 s, then 5 s at most (with jitter) while settling', () => {
    const pending = detail({ status: 'pending' });
    expect([0, 1, 2, 3, 9].map((polls) => detailPollMs(pending, polls, half))).toEqual([
      750, 1500, 3000, 3750, 3750,
    ]);
  });

  it('stays within the jitter range at both ends', () => {
    const pending = detail({ status: 'pending' });
    expect(detailPollMs(pending, 0, () => 0)).toBe(500);
    expect(detailPollMs(pending, 0, () => 0.999)).toBe(999);
    expect(detailPollMs(pending, 20, () => 0)).toBe(2500);
  });

  it('polls while a refund is out', () => {
    expect(detailPollMs(detail({ refunds: [refund('pending')] }), 0, half)).toBe(750);
  });

  it('does not poll a settled payment, nor before the first read', () => {
    expect(detailPollMs(detail(), 0, half)).toBe(false);
    expect(detailPollMs(undefined, 0, half)).toBe(false);
  });

  it('treats a negative count (no read yet) as the first poll', () => {
    expect(detailPollMs(detail({ status: 'pending' }), -1, half)).toBe(750);
  });
});

describe('lineTotals', () => {
  it('multiplies quantity by unit price in whole cents and adds the lines up', () => {
    const totals = lineTotals(detail().items);
    expect(totals.lines.map((line) => line.total)).toEqual([340, 260]);
    expect(totals.sum).toBe(600);
  });

  it('gives 0 for no items', () => {
    expect(lineTotals([])).toEqual({ lines: [], sum: 0 });
  });

  it('is exact where floating-point euros are not (3 × 1,15 €)', () => {
    const items = [{ itemId: 'i', name: { de: 'x', en: 'x' }, quantity: 3, unitPriceCents: 115 }];
    expect(lineTotals(items).sum).toBe(345);
  });

  it('throws on a broken figure instead of showing it as money', () => {
    const item = { itemId: 'i', name: { de: 'x', en: 'x' } };
    expect(() => lineTotals([{ ...item, quantity: 1.5, unitPriceCents: 200 }])).toThrow();
    expect(() => lineTotals([{ ...item, quantity: 1, unitPriceCents: -1 }])).toThrow();
  });
});

describe('linesMatchAmount', () => {
  it('is true when the lines add up to the server amount', () => {
    expect(linesMatchAmount(lineTotals(detail().items), 600)).toBe(true);
  });

  it('is false when they do not, so the page can say so', () => {
    expect(linesMatchAmount(lineTotals(detail().items), 550)).toBe(false);
  });
});

describe('refundAnchorId', () => {
  it('names the refund row the timeline links to', () => {
    expect(refundAnchorId('ref_53a8d5679cca2b3d')).toBe('refund-ref_53a8d5679cca2b3d');
  });
});

describe('detailLoadError', () => {
  const http = (status: number, code: string) =>
    new ApiRequestError({
      kind: 'http',
      problem: { status, code, title: code, detail: null, retryable: status >= 500 },
    });

  it('404 is "not found", 403 is "not allowed"', () => {
    expect(detailLoadError(http(404, 'not_found'))).toBe('notFound');
    expect(detailLoadError(http(403, 'forbidden'))).toBe('forbidden');
  });

  it('anything else is a failed read with a retry', () => {
    expect(detailLoadError(http(503, 'unavailable'))).toBe('other');
    expect(detailLoadError(new ApiRequestError({ kind: 'network', cause: null }))).toBe('other');
    expect(detailLoadError(new Error('boom'))).toBe('other');
  });
});
