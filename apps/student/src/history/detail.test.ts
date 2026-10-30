import type { PaymentDetail, Refund } from '@mensa/api';
import { describe, expect, it } from 'vitest';
import { detailIsSettling, detailPollMs, eventLabelKey, mergeDetail } from './detail';

const refund = (status: Refund['status']): Refund => ({
  id: 'ref_1',
  paymentId: 'pay_1',
  amountCents: 100,
  currency: 'EUR',
  status,
  reason: null,
  createdAt: '2026-10-29T05:26:48.571Z',
  updatedAt: '2026-10-29T05:26:51.319Z',
});

const detail = (change: Partial<PaymentDetail> = {}): PaymentDetail => ({
  id: 'pay_1',
  orderId: 'ord_1',
  status: 'confirmed',
  amountCents: 890,
  currency: 'EUR',
  priceGroup: 'student',
  mensa: { id: 'mensa_campus', name: 'Mensa am Campus' },
  till: { id: 'till_campus_1', name: 'Kasse 1' },
  payer: { id: 'usr_student', displayName: 'Test Student' },
  items: [],
  refundedAmountCents: 0,
  pendingRefundAmountCents: 0,
  refundableAmountCents: 890,
  needsAttention: false,
  attentionReasons: [],
  createdAt: '2026-10-29T05:26:38.139Z',
  updatedAt: '2026-10-29T05:26:40.030Z',
  version: 2,
  refunds: [],
  history: [],
  ...change,
});

// The middle of pollDelayMs' jitter range: 0.5 → three quarters of the ceiling.
const half = () => 0.5;

describe('mergeDetail', () => {
  it('takes the first read', () => {
    const first = detail();
    expect(mergeDetail(undefined, first)).toBe(first);
  });

  it('keeps a refund the screen showed when an older read arrives (stale read)', () => {
    const withRefund = detail({ version: 4, refunds: [refund('completed')] });
    expect(mergeDetail(withRefund, detail({ version: 2 }))).toBe(withRefund);
  });

  it('takes a newer read', () => {
    const newer = detail({ version: 3, refunds: [refund('pending')] });
    expect(mergeDetail(detail({ version: 2 }), newer)).toBe(newer);
  });
});

describe('detailIsSettling', () => {
  it('is true while the payment is pending', () => {
    expect(detailIsSettling(detail({ status: 'pending' }))).toBe(true);
  });

  it('is true while a refund is pending', () => {
    expect(detailIsSettling(detail({ refunds: [refund('completed'), refund('pending')] }))).toBe(
      true,
    );
  });

  it('is false once everything is final', () => {
    expect(detailIsSettling(detail())).toBe(false);
    expect(detailIsSettling(detail({ status: 'declined' }))).toBe(false);
    expect(detailIsSettling(detail({ refunds: [refund('completed'), refund('failed')] }))).toBe(
      false,
    );
  });
});

describe('detailPollMs', () => {
  it('polls 1 s, 2 s, 4 s, then 5 s at most (with jitter) while settling', () => {
    const pending = detail({ status: 'pending' });
    expect([0, 1, 2, 3, 9].map((polls) => detailPollMs(pending, polls, half))).toEqual([
      750, 1500, 3000, 3750, 3750,
    ]);
  });

  it('polls while a refund is out', () => {
    expect(detailPollMs(detail({ refunds: [refund('pending')] }), 0, half)).toBe(750);
  });

  it('stops when nothing can change by itself, and before the first read', () => {
    expect(detailPollMs(detail(), 0, half)).toBe(false);
    expect(detailPollMs(undefined, 0, half)).toBe(false);
  });
});

describe('eventLabelKey', () => {
  it.each([
    'payment_created',
    'payment_confirmed',
    'payment_declined',
    'refund_requested',
    'refund_completed',
    'refund_failed',
  ])('has a text for %s', (type) => {
    expect(eventLabelKey(type)).toBe(`detail.event.${type}`);
  });

  it.each(['payment_disputed', '', 'toString', '__proto__'])(
    'returns null for a kind it does not know: %j',
    (type) => {
      expect(eventLabelKey(type)).toBeNull();
    },
  );
});
