// API shapes → the domain's read shapes.
//
// The reducers in @mensa/domain read small, strict types (OrderRead, PaymentRead, ...).
// The API sends bigger objects whose "may be null" fields come out of the generator as
// `field?: T | null`. Two rules turn one into the other:
// 1. null becomes ABSENT. Our tsconfig has exactOptionalPropertyTypes, so `paymentId?: string`
//    accepts neither null nor an explicit undefined: the property is added only when it has a value.
// 2. Every money integer goes through cents(), which throws on a fraction or a negative
//    number. A server sending 3.4 cents broke its contract; failing loudly beats paying wrong.
// Versions are copied as they are: merging reads by version is the domain's job (mergeNewest).

import {
  cents,
  type OrderRead,
  type PaymentDetail as PaymentDetailRead,
  type PaymentRead,
  type RefundRead,
} from '@mensa/domain';
import type { Order, Payment, PaymentDetail, Refund } from './types';

/**
 * The fields the pay flow reads, or null when this order has no price for the caller.
 *
 * Why null: `amountCents` is filled only in the PAYER's view of an order (the spec:
 * "Payer view only: what the caller pays"; live, GET /orders/{id} as a student fills it and
 * priceGroup). A cashier's view has `amounts` per price group instead. Guessing a price, or
 * using 0, would be wrong money; so the caller treats null as "this account cannot pay this
 * order" and shows that, instead of a review screen with an invented amount.
 */
export function toOrderRead(order: Order): OrderRead | null {
  if (typeof order.amountCents !== 'number') return null;
  const read: OrderRead = {
    id: order.id,
    status: order.status,
    amountCents: cents(order.amountCents),
    expiresAt: order.expiresAt,
    version: order.version,
  };
  return typeof order.paymentId === 'string' ? { ...read, paymentId: order.paymentId } : read;
}

/** The fields the pay flow reads from a payment (POST 201 body, GET /payments/{id}, list rows). */
export function toPaymentRead(payment: Payment | PaymentDetail): PaymentRead {
  return {
    id: payment.id,
    orderId: payment.orderId,
    status: payment.status,
    amountCents: cents(payment.amountCents),
    version: payment.version,
  };
}

/** One refund as the refund flow reads it. */
export function toRefundRead(refund: Refund): RefundRead {
  return { id: refund.id, status: refund.status, amountCents: cents(refund.amountCents) };
}

/** The payment detail fields the refund flow reads (GET /payments/{id}). */
export function toPaymentDetail(detail: PaymentDetail): PaymentDetailRead {
  return {
    id: detail.id,
    version: detail.version,
    refundableAmountCents: cents(detail.refundableAmountCents),
    refunds: detail.refunds.map(toRefundRead),
  };
}
