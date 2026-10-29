// Sample API bodies for this package's own tests, shaped like the live server's answers.
// Internal: not listed in package.json `exports`, so apps cannot import it.

import type { Order, Payment, PaymentDetail, Refund, Session } from '../types';

/** An order as the PAYER sees it: amountCents and priceGroup filled, no `amounts`. */
export const payerOrder: Order = {
  id: 'ord_1',
  status: 'open',
  mensa: { id: 'm1', name: 'Mensa am Campus' },
  till: { id: 't1', name: 'Till 1' },
  items: [],
  qrPayload: 'zahln://pay?order=ord_1',
  currency: 'EUR',
  priceGroup: 'student',
  amountCents: 340,
  paymentId: null,
  createdAt: '2026-10-29T10:10:00Z',
  expiresAt: '2026-10-29T10:15:00Z',
  version: 1,
};

/** The same order as the CASHIER sees it: a price per group, no amountCents. */
export const cashierOrder: Order = {
  ...payerOrder,
  priceGroup: null,
  amountCents: null,
  amounts: { student: 340, staff: 480, guest: 620 },
};

export const payment: Payment = {
  id: 'pay_1',
  orderId: 'ord_1',
  status: 'confirmed',
  amountCents: 340,
  currency: 'EUR',
  priceGroup: 'student',
  mensa: { id: 'm1', name: 'Mensa am Campus' },
  till: { id: 't1', name: 'Till 1' },
  payer: { id: 'u_student', displayName: 'Student' },
  items: [],
  refundedAmountCents: 0,
  pendingRefundAmountCents: 100,
  refundableAmountCents: 240,
  needsAttention: false,
  attentionReasons: [],
  createdAt: '2026-10-29T10:11:00Z',
  updatedAt: '2026-10-29T10:11:05Z',
  version: 3,
};

export const refund: Refund = {
  id: 'ref_1',
  paymentId: 'pay_1',
  amountCents: 100,
  currency: 'EUR',
  status: 'pending',
  reason: null,
  createdAt: '2026-10-29T10:20:00Z',
  updatedAt: '2026-10-29T10:20:00Z',
};

export const paymentDetail: PaymentDetail = { ...payment, refunds: [refund], history: [] };

export const session: Session = {
  accessToken: 'tok_1',
  tokenType: 'Bearer',
  expiresAt: '2026-10-29T10:20:00Z',
  user: {
    id: 'u_student',
    displayName: 'Student',
    role: 'student',
    priceGroup: 'student',
    tillId: null,
  },
};
