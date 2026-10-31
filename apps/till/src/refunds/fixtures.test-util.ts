// Test data for the refund tests: a payment as GET /payments/{id} returns it (the shape seen
// live on 31 Oct), and one refund. Not a test file itself (no `.test.ts`), so Vitest does not
// run it, and the app never imports it.
import type { PaymentDetail, Refund } from '@mensa/api';

export const refund = (change: Partial<Refund> = {}): Refund => ({
  id: 'ref_1',
  paymentId: 'pay_1',
  amountCents: 150,
  currency: 'EUR',
  status: 'pending',
  reason: null,
  createdAt: '2026-10-31T09:00:01.000Z',
  updatedAt: '2026-10-31T09:00:01.000Z',
  ...change,
});

/** A guest's 6,00 € at till 1 this morning, nothing refunded yet. */
export const detail = (change: Partial<PaymentDetail> = {}): PaymentDetail => ({
  id: 'pay_1',
  orderId: 'ord_1',
  status: 'confirmed',
  amountCents: 600,
  currency: 'EUR',
  priceGroup: 'guest',
  mensa: { id: 'mensa_campus', name: 'Mensa am Campus' },
  till: { id: 'till_campus_1', name: 'Kasse 1' },
  payer: { id: 'usr_guest', displayName: 'Test Guest' },
  items: [],
  refundedAmountCents: 0,
  pendingRefundAmountCents: 0,
  refundableAmountCents: 600,
  needsAttention: false,
  attentionReasons: [],
  createdAt: '2026-10-31T08:01:47.739Z',
  updatedAt: '2026-10-31T08:01:49.000Z',
  version: 2,
  refunds: [],
  history: [],
  ...change,
});
