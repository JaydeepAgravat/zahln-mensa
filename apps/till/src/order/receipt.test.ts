import type { Order, PaymentDetail } from '@mensa/api';
import { describe, expect, it } from 'vitest';
import { paymentPollMs, receiptFor } from './receipt';
import { sampleOrder } from './sampleOrder';

const paidOrder: Order = { ...sampleOrder, status: 'paid', paymentId: 'pay_1', version: 3 };

// The shape GET /payments/{id} gave a cashier live on 31 Oct (fields the receipt does not read
// are filled with plausible values).
const payment: PaymentDetail = {
  id: 'pay_1',
  orderId: sampleOrder.id,
  status: 'confirmed',
  amountCents: 480,
  currency: 'EUR',
  priceGroup: 'staff',
  mensa: sampleOrder.mensa,
  till: sampleOrder.till,
  payer: { id: 'u_staff', displayName: 'Test Staff' },
  items: [],
  refundedAmountCents: 0,
  pendingRefundAmountCents: 0,
  refundableAmountCents: 480,
  needsAttention: false,
  attentionReasons: [],
  createdAt: '2026-10-31T10:01:00Z',
  updatedAt: '2026-10-31T10:01:07Z',
  version: 2,
  refunds: [],
  history: [],
} as unknown as PaymentDetail;

describe('receiptFor', () => {
  it('nothing known before the payment is read', () => {
    expect(receiptFor(paidOrder, undefined)).toEqual({
      amountCents: null,
      priceGroup: null,
      payerName: null,
      confirmed: false,
    });
  });

  it('confirmed: the payment’s own amount, group and payer', () => {
    expect(receiptFor(paidOrder, payment)).toEqual({
      amountCents: 480,
      priceGroup: 'staff',
      payerName: 'Test Staff',
      confirmed: true,
    });
  });

  it('a stale pending read while the order says paid: the order’s price for that group', () => {
    const pending = { ...payment, status: 'pending' as const, amountCents: 999, version: 1 };
    expect(receiptFor(paidOrder, pending)).toEqual({
      amountCents: 480,
      priceGroup: 'staff',
      payerName: 'Test Staff',
      confirmed: false,
    });
  });

  it('a read of another payment (an earlier, declined try) is not this receipt', () => {
    expect(receiptFor(paidOrder, { ...payment, id: 'pay_0' }).amountCents).toBeNull();
  });

  it('a broken amount throws instead of showing a wrong total', () => {
    expect(() => receiptFor(paidOrder, { ...payment, amountCents: 4.8 })).toThrow();
  });
});

describe('paymentPollMs', () => {
  const MID = () => 0.5;

  it('polls while pending (2 s, then 5 s)', () => {
    expect(paymentPollMs('pending', 0, MID)).toBe(2000);
    expect(paymentPollMs('pending', 5, MID)).toBe(5000);
  });

  it('stops once confirmed or declined', () => {
    expect(paymentPollMs('confirmed', 0, MID)).toBe(false);
    expect(paymentPollMs('declined', 0, MID)).toBe(false);
  });

  it('keeps trying without an answer', () => {
    expect(paymentPollMs(undefined, 0, MID)).toBe(2000);
  });
});
