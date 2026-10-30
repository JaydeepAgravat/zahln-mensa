import { ApiRequestError } from '@mensa/api';
import {
  cents,
  initialPayIntent,
  payIntentReducer,
  type OrderRead,
  type PayIntentState,
} from '@mensa/domain';
import { describe, expect, it } from 'vitest';
import { toScreenState, type OrderQueryView } from './screenState';

const order: OrderRead = {
  id: 'ord_test1',
  status: 'open',
  amountCents: cents(820),
  expiresAt: '2026-10-30T10:05:00.000Z',
  version: 1,
};

const loading = initialPayIntent('ord_test1');
const nothingYet: OrderQueryView = { read: undefined, error: null };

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
    expect(toScreenState(loading, nothingYet)).toEqual({ kind: 'loading' });
  });

  it('shows not found for a 404 not_found', () => {
    const query = { read: undefined, error: httpError('not_found', 404) };
    expect(toScreenState(loading, query)).toEqual({ kind: 'notFound' });
  });

  it('shows a retryable error for any other server error', () => {
    const query = { read: undefined, error: httpError('unavailable', 503) };
    expect(toScreenState(loading, query)).toEqual({ kind: 'loadFailed' });
  });

  it('shows a retryable error when there was no answer at all', () => {
    const query = { read: undefined, error: new ApiRequestError({ kind: 'timeout' }) };
    expect(toScreenState(loading, query)).toEqual({ kind: 'loadFailed' });
  });

  it('shows a retryable error for an error that is not from the API', () => {
    const query = { read: undefined, error: new Error('broken amount') };
    expect(toScreenState(loading, query)).toEqual({ kind: 'loadFailed' });
  });

  it('shows cannotPay when the order has no price for this account', () => {
    expect(toScreenState(loading, { read: null, error: null })).toEqual({ kind: 'cannotPay' });
  });

  it('shows loading in the one render between the answer and the reducer seeing it', () => {
    expect(toScreenState(loading, { read: order, error: null })).toEqual({ kind: 'loading' });
  });
});

describe('toScreenState after the reducer has the order', () => {
  const ok: OrderQueryView = { read: order, error: null };

  it('an open order → review with the reducer’s order', () => {
    expect(toScreenState(afterRead(order), ok)).toEqual({
      kind: 'review',
      order,
      payTapped: false,
    });
  });

  it('Pay tapped → still the review, marked as tapped', () => {
    const tapped = payIntentReducer(afterRead(order), { type: 'PAY_TAPPED' });
    expect(toScreenState(tapped, ok)).toEqual({ kind: 'review', order, payTapped: true });
  });

  it('a later failed refetch does not replace the review with an error', () => {
    const query = { read: order, error: httpError('unavailable', 503) };
    expect(toScreenState(afterRead(order), query).kind).toBe('review');
  });

  it('an order someone else is paying → orderBusy', () => {
    const paying = { ...order, status: 'paying' as const };
    expect(toScreenState(afterRead(paying), ok)).toEqual({ kind: 'orderBusy' });
  });

  it('an expired order → expired', () => {
    const expired = { ...order, status: 'expired' as const };
    expect(toScreenState(afterRead(expired), ok)).toEqual({ kind: 'expired' });
  });

  it('review → expired when the refetch at 0 s says expired (same version)', () => {
    const review = afterRead(order);
    const expired = payIntentReducer(review, {
      type: 'ORDER_READ',
      order: { ...order, status: 'expired' },
    });
    expect(toScreenState(expired, ok)).toEqual({ kind: 'expired' });
  });

  it('an order that is already paid → alreadyPaid', () => {
    const paid = { ...order, status: 'paid' as const, version: 3 };
    expect(toScreenState(afterRead(paid), ok)).toEqual({ kind: 'alreadyPaid' });
  });

  it('any other failure shows its code', () => {
    const failed: PayIntentState = {
      kind: 'failed',
      orderId: 'ord_test1',
      reason: 'forbidden',
      code: 'forbidden',
    };
    expect(toScreenState(failed, ok)).toEqual({ kind: 'failed', code: 'forbidden' });
  });

  it('states that only exist once F6 sends payments → notWiredYet', () => {
    const submitting: PayIntentState = {
      kind: 'submitting',
      intent: { key: 'k1', orderId: 'ord_test1', amountCents: cents(820) },
      attempt: 1,
    };
    expect(toScreenState(submitting, ok)).toEqual({ kind: 'notWiredYet' });
  });
});
