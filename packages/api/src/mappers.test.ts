import { describe, expect, it } from 'vitest';
import { toOrderRead, toPaymentDetail, toPaymentRead, toRefundRead } from './mappers';
import { cashierOrder, payerOrder, payment, paymentDetail, refund } from './testing/samples';

describe('toOrderRead', () => {
  it('keeps the fields the pay flow reads, with amountCents as Cents', () => {
    expect(toOrderRead(payerOrder)).toEqual({
      id: 'ord_1',
      status: 'open',
      amountCents: 340,
      expiresAt: '2026-10-29T10:15:00Z',
      version: 1,
    });
  });

  it('leaves paymentId out (not undefined) when the server sends null', () => {
    const read = toOrderRead(payerOrder);
    expect(read !== null && 'paymentId' in read).toBe(false);
  });

  it('leaves paymentId out when the server leaves it out', () => {
    const withoutPaymentId = { ...payerOrder };
    delete withoutPaymentId.paymentId;
    const read = toOrderRead(withoutPaymentId);
    expect(read !== null && 'paymentId' in read).toBe(false);
  });

  it('copies paymentId when the server sends one', () => {
    expect(toOrderRead({ ...payerOrder, status: 'paying', paymentId: 'pay_1' })).toMatchObject({
      status: 'paying',
      paymentId: 'pay_1',
    });
  });

  it('returns null for an order without a price for this caller (the cashier view)', () => {
    expect(toOrderRead(cashierOrder)).toBeNull();
  });

  it('throws on an amount that is not whole cents instead of rounding money', () => {
    expect(() => toOrderRead({ ...payerOrder, amountCents: 3.4 })).toThrow(/whole number/);
  });
});

describe('toPaymentRead', () => {
  it('keeps id, orderId, status, amount and version from a payment', () => {
    expect(toPaymentRead(payment)).toEqual({
      id: 'pay_1',
      orderId: 'ord_1',
      status: 'confirmed',
      amountCents: 340,
      version: 3,
    });
  });

  it('reads a payment detail the same way', () => {
    expect(toPaymentRead(paymentDetail)).toEqual(toPaymentRead(payment));
  });
});

describe('toRefundRead', () => {
  it('keeps id, status and amount', () => {
    expect(toRefundRead(refund)).toEqual({ id: 'ref_1', status: 'pending', amountCents: 100 });
  });
});

describe('toPaymentDetail', () => {
  it('keeps id, version, the refundable amount and every refund', () => {
    expect(toPaymentDetail(paymentDetail)).toEqual({
      id: 'pay_1',
      version: 3,
      refundableAmountCents: 240,
      refunds: [{ id: 'ref_1', status: 'pending', amountCents: 100 }],
    });
  });
});
