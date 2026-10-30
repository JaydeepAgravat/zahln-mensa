import { ApiRequestError } from '@mensa/api';
import {
  cents,
  initialPayIntent,
  payIntentReducer,
  type CheckingState,
  type OrderRead,
  type PayFailReason,
  type PayIntentState,
} from '@mensa/domain';
import { describe, expect, it } from 'vitest';
import { checkingView, toScreenState, type ConfigView, type OrderQueryView } from './screenState';

const order: OrderRead = {
  id: 'ord_test1',
  status: 'open',
  amountCents: cents(820),
  expiresAt: '2026-10-30T10:05:00.000Z',
  version: 1,
};

const loading = initialPayIntent('ord_test1');
const nothingYet: OrderQueryView = { read: undefined, error: null };
const configOk: ConfigView = { gate: 'ok', failed: false };

// The reducer state after one read of `read`, built with the real reducer.
function afterRead(read: OrderRead): PayIntentState {
  return payIntentReducer(loading, { type: 'ORDER_READ', order: read });
}

function httpError(code: string, status: number): ApiRequestError {
  return new ApiRequestError({
    kind: 'http',
    problem: { code, status, retryable: false, title: code, detail: null },
  });
}

describe('toScreenState before the first good read', () => {
  it('shows loading while nothing has arrived', () => {
    expect(toScreenState(loading, nothingYet, configOk)).toEqual({ kind: 'loading' });
  });

  it('shows not found for a 404 not_found', () => {
    const query = { read: undefined, error: httpError('not_found', 404) };
    expect(toScreenState(loading, query, configOk)).toEqual({ kind: 'notFound' });
  });

  it('shows a retryable error for any other server error', () => {
    const query = { read: undefined, error: httpError('unavailable', 503) };
    expect(toScreenState(loading, query, configOk)).toEqual({ kind: 'loadFailed' });
  });

  it('shows a retryable error when there was no answer at all', () => {
    const query = { read: undefined, error: new ApiRequestError({ kind: 'timeout' }) };
    expect(toScreenState(loading, query, configOk)).toEqual({ kind: 'loadFailed' });
  });

  it('shows a retryable error for an error that is not from the API', () => {
    const query = { read: undefined, error: new Error('broken amount') };
    expect(toScreenState(loading, query, configOk)).toEqual({ kind: 'loadFailed' });
  });

  it('shows cannotPay when the order has no price for this account', () => {
    expect(toScreenState(loading, { read: null, error: null }, configOk)).toEqual({
      kind: 'cannotPay',
    });
  });

  it('shows loading in the one render between the answer and the reducer seeing it', () => {
    expect(toScreenState(loading, { read: order, error: null }, configOk)).toEqual({
      kind: 'loading',
    });
  });
});

describe('toScreenState after the reducer has the order', () => {
  const ok: OrderQueryView = { read: order, error: null };

  it('an open order → review with the reducer’s order', () => {
    expect(toScreenState(afterRead(order), ok, configOk)).toEqual({
      kind: 'review',
      order,
      payTapped: false,
      payButton: 'ready',
    });
  });

  it('Pay tapped → still the review, marked as tapped', () => {
    const tapped = payIntentReducer(afterRead(order), { type: 'PAY_TAPPED' });
    expect(toScreenState(tapped, ok, configOk)).toEqual({
      kind: 'review',
      order,
      payTapped: true,
      payButton: 'ready',
    });
  });

  it('a later failed refetch does not replace the review with an error', () => {
    const query = { read: order, error: httpError('unavailable', 503) };
    expect(toScreenState(afterRead(order), query, configOk).kind).toBe('review');
  });

  it('an order someone else is paying → orderBusy', () => {
    const paying = { ...order, status: 'paying' as const };
    expect(toScreenState(afterRead(paying), ok, configOk)).toEqual({ kind: 'orderBusy' });
  });

  it('an expired order → expired', () => {
    const expired = { ...order, status: 'expired' as const };
    expect(toScreenState(afterRead(expired), ok, configOk)).toEqual({ kind: 'expired' });
  });

  it('review → expired when the refetch at 0 s says expired (same version)', () => {
    const review = afterRead(order);
    const expired = payIntentReducer(review, {
      type: 'ORDER_READ',
      order: { ...order, status: 'expired' },
    });
    expect(toScreenState(expired, ok, configOk)).toEqual({ kind: 'expired' });
  });

  it('an order that is already paid → alreadyPaid', () => {
    const paid = { ...order, status: 'paid' as const, version: 3 };
    expect(toScreenState(afterRead(paid), ok, configOk)).toEqual({ kind: 'alreadyPaid' });
  });

  it('any other failure shows its code', () => {
    const failed: PayIntentState = {
      kind: 'failed',
      orderId: 'ord_test1',
      reason: 'forbidden',
      code: 'forbidden',
    };
    expect(toScreenState(failed, ok, configOk)).toEqual({ kind: 'failed', code: 'forbidden' });
  });
});

describe('toScreenState once the payment is sent', () => {
  const ok: OrderQueryView = { read: order, error: null };
  const submitting = payIntentReducer(payIntentReducer(afterRead(order), { type: 'PAY_TAPPED' }), {
    type: 'SUBMIT',
    key: 'k1',
  });
  const pending = {
    id: 'pay_1',
    orderId: 'ord_test1',
    status: 'pending' as const,
    amountCents: cents(820),
    version: 1,
  };
  const checking = payIntentReducer(submitting, {
    type: 'SUBMITTED',
    payment: pending,
    replayed: false,
    nowMs: 0,
  });
  const failedWith = (reason: PayFailReason, code: string = reason): PayIntentState => ({
    kind: 'failed',
    orderId: 'ord_test1',
    reason,
    code,
  });

  it('submitting → sending, with the attempt', () => {
    expect(toScreenState(submitting, ok, configOk)).toEqual({ kind: 'sending', attempt: 1 });
    const retry = payIntentReducer(submitting, { type: 'RETRY_LATER', nowMs: 0 });
    expect(toScreenState(retry, ok, configOk)).toEqual({ kind: 'sending', attempt: 2 });
  });

  it('a pending payment → checking with our amount, never paid', () => {
    expect(toScreenState(checking, ok, configOk)).toEqual({
      kind: 'checking',
      amountCents: cents(820),
      checking,
    });
  });

  it('a lost answer → checking, never failed', () => {
    const lost = payIntentReducer(submitting, { type: 'LOST', nowMs: 0 });
    expect(toScreenState(lost, ok, configOk).kind).toBe('checking');
  });

  it('paid only when the server confirmed our payment', () => {
    const confirmed = payIntentReducer(checking, {
      type: 'PAYMENT_READ',
      payment: { ...pending, status: 'confirmed', version: 2 },
    });
    expect(toScreenState(confirmed, ok, configOk)).toEqual({
      kind: 'paid',
      amountCents: cents(820),
    });
  });

  it('declined → declined with the amount', () => {
    const declined = payIntentReducer(checking, {
      type: 'PAYMENT_READ',
      payment: { ...pending, status: 'declined', version: 2 },
    });
    expect(toScreenState(declined, ok, configOk)).toEqual({
      kind: 'declined',
      amountCents: cents(820),
    });
  });

  it('a stale read of an older version changes nothing', () => {
    const confirmed = payIntentReducer(checking, {
      type: 'PAYMENT_READ',
      payment: { ...pending, status: 'confirmed', version: 0 },
    });
    expect(toScreenState(confirmed, ok, configOk).kind).toBe('checking');
  });

  it('payments_disabled → paused', () => {
    expect(toScreenState(failedWith('payments_disabled'), ok, configOk)).toEqual({
      kind: 'paused',
    });
  });

  it('idempotency_mismatch → the bug notice with its code', () => {
    expect(toScreenState(failedWith('idempotency_mismatch'), ok, configOk)).toEqual({
      kind: 'bug',
      code: 'idempotency_mismatch',
    });
  });

  it('our POST refused because the order is paid → alreadyPaid, not paid', () => {
    const refused = payIntentReducer(submitting, {
      type: 'REJECTED',
      code: 'order_already_paid',
      rawCode: 'order_already_paid',
    });
    expect(toScreenState(refused, ok, configOk)).toEqual({ kind: 'alreadyPaid' });
  });

  it.each(['not_found', 'invalid_request', 'unknown'] as const)(
    '%s → failed with the raw code',
    (reason) => {
      expect(toScreenState(failedWith(reason, 'teapot'), ok, configOk)).toEqual({
        kind: 'failed',
        code: 'teapot',
      });
    },
  );

  it('signed out mid-payment → leaving', () => {
    const blocked = payIntentReducer(submitting, { type: 'BLOCKED', by: 'signed_out' });
    expect(toScreenState(blocked, ok, configOk)).toEqual({ kind: 'leaving' });
  });

  it('an update requirement does not hide a payment that is already out', () => {
    const tooOld: ConfigView = { gate: 'updateRequired', failed: false };
    expect(toScreenState(submitting, ok, tooOld).kind).toBe('sending');
    expect(toScreenState(checking, ok, tooOld).kind).toBe('checking');
  });
});

describe('toScreenState with the config gate', () => {
  const ok: OrderQueryView = { read: order, error: null };
  const review = afterRead(order);

  function payButtonWith(config: ConfigView) {
    const screen = toScreenState(review, ok, config);
    return screen.kind === 'review' ? screen.payButton : screen.kind;
  }

  it('Pay is ready when the config says ok', () => {
    expect(payButtonWith({ gate: 'ok', failed: false })).toBe('ready');
  });

  it('Pay waits while the config is still loading', () => {
    expect(payButtonWith({ gate: 'unknown', failed: false })).toBe('waitingForConfig');
  });

  it('a failed config fetch does not block Pay (the server checks again)', () => {
    expect(payButtonWith({ gate: 'unknown', failed: true })).toBe('ready');
  });

  it('payments paused → the review stays, Pay is replaced', () => {
    expect(payButtonWith({ gate: 'paymentsDisabled', failed: false })).toBe('paused');
  });

  it('update required → the update screen, even before the order has loaded', () => {
    const config: ConfigView = { gate: 'updateRequired', failed: false };
    expect(toScreenState(loading, nothingYet, config)).toEqual({ kind: 'updateRequired' });
    expect(toScreenState(review, ok, config)).toEqual({ kind: 'updateRequired' });
  });

  it('update required does not hide an order that is already settled', () => {
    const expired = afterRead({ ...order, status: 'expired' });
    const config: ConfigView = { gate: 'updateRequired', failed: false };
    expect(toScreenState(expired, ok, config)).toEqual({ kind: 'expired' });
  });
});

describe('checkingView', () => {
  const since = 1_000_000;
  const checking: CheckingState = {
    kind: 'checking',
    intent: { key: 'k1', orderId: 'ord_test1', amountCents: cents(820) },
    attempt: 2,
    checkingSince: since,
    paymentId: null,
    payment: null,
    order: null,
  };

  it.each([
    [0, 'checking'],
    [9_999, 'checking'],
    [10_000, 'taking_longer'],
    [44_999, 'taking_longer'],
    [45_000, 'still_checking'],
    [600_000, 'still_checking'],
  ] as const)('after %i ms → %s', (elapsed, phase) => {
    expect(checkingView(checking, since + elapsed, null).phase).toBe(phase);
  });

  it('offers the choice only from 45 s', () => {
    expect(checkingView(checking, since + 44_999, null).offerChoice).toBe(false);
    expect(checkingView(checking, since + 45_000, null).offerChoice).toBe(true);
  });

  it('"Keep waiting" hides the choice for another 45 s, then asks again', () => {
    const tapped = since + 50_000;
    expect(checkingView(checking, tapped, tapped).offerChoice).toBe(false);
    expect(checkingView(checking, tapped + 44_999, tapped).offerChoice).toBe(false);
    expect(checkingView(checking, tapped + 45_000, tapped).offerChoice).toBe(true);
  });

  it('keeps the phase while the choice is hidden', () => {
    expect(checkingView(checking, since + 60_000, since + 50_000).phase).toBe('still_checking');
  });
});
