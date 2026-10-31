// What the till shows for a paid order, from the order and (once read) its payment. Pure, so
// Vitest checks every case in Node (receipt.test.ts).
//
// The ORDER is the till's truth: once GET /orders/{id} says `paid`, the screen says "Paid",
// whatever the payment read says or whether it has arrived. The payment only adds the details
// a receipt needs: how much was paid, by which price group, and by whom.
import type { Order, PaymentDetail, PaymentStatus, PriceGroup, Random } from '@mensa/api';
import { cents, type Cents } from '@mensa/domain';
import { nextPollMs } from './poll';

/** The details of a paid order the screen can show right now. */
export interface Receipt {
  /** What was paid, or null while unknown (no payment read yet). */
  amountCents: Cents | null;
  /** The payer's price group, or null while unknown. */
  priceGroup: PriceGroup | null;
  /** The payer's display name (the server gives it to the cashier), or null while unknown. */
  payerName: string | null;
  /** The payment says confirmed: the chip may say so too. */
  confirmed: boolean;
}

/**
 * The receipt of a paid order:
 * - no payment read yet (or a read of another payment): nothing known, the screen shows
 *   "Loading the receipt…" under "Paid";
 * - the payment says confirmed: its own amount, group and payer;
 * - the payment says pending or declined while the order says paid: a stale read of the
 *   payment (the order only becomes paid once the payment is confirmed). The group and the
 *   payer are already right, and the amount is the order's price for that group, which is
 *   exactly what the payment was checked against (amount_mismatch otherwise).
 * cents() checks every amount: a broken one throws instead of showing a wrong total.
 */
export function receiptFor(order: Order, payment: PaymentDetail | undefined): Receipt {
  if (payment === undefined || payment.id !== order.paymentId) {
    return { amountCents: null, priceGroup: null, payerName: null, confirmed: false };
  }
  const confirmed = payment.status === 'confirmed';
  const fromOrder = order.amounts?.[payment.priceGroup];
  const amount = confirmed ? payment.amountCents : (fromOrder ?? payment.amountCents);
  return {
    amountCents: cents(amount),
    priceGroup: payment.priceGroup,
    payerName: payment.payer.displayName,
    confirmed,
  };
}

/**
 * The payment query's refetchInterval: only while it says pending (a read from before the
 * payment was decided), on the order's schedule (2 s, then 5 s, with jitter). Confirmed or
 * declined is final for this screen: false, no more reads. `undefined` (the first read
 * failed, e.g. a 404 while the server catches up) keeps trying.
 */
export function paymentPollMs(
  status: PaymentStatus | undefined,
  pollsSinceChange: number,
  random: Random = Math.random,
): number | false {
  if (status === 'confirmed' || status === 'declined') return false;
  return nextPollMs(pollsSinceChange, random);
}
