import {
  cents,
  initialPayIntent,
  nextAction,
  payIntentReducer,
  type OrderRead,
  type PayIntent,
  type PayIntentState,
  type PaymentRead,
} from '@mensa/domain';
import { describe, expect, it } from 'vitest';
import { actionKey, authOutcome, orderPollMs, resultHaptic, storeUpdate } from './effects';

const order: OrderRead = {
  id: 'ord_test1',
  status: 'open',
  amountCents: cents(820),
  expiresAt: '2026-10-30T10:05:00.000Z',
  version: 1,
};
const intent: PayIntent = { key: 'key-1', orderId: 'ord_test1', amountCents: cents(820) };
const payment: PaymentRead = {
  id: 'pay_1',
  orderId: 'ord_test1',
  status: 'pending',
  amountCents: cents(820),
  version: 1,
};

// Runs the real reducer from the first state through `events`.
function run(...events: Parameters<typeof payIntentReducer>[1][]): PayIntentState {
  return events.reduce(payIntentReducer, initialPayIntent('ord_test1'));
}
const submitting = run(
  { type: 'ORDER_READ', order },
  { type: 'PAY_TAPPED' },
  { type: 'SUBMIT', key: 'key-1' },
);
const lost = payIntentReducer(submitting, { type: 'LOST', nowMs: 1000 });
const pending = payIntentReducer(submitting, {
  type: 'SUBMITTED',
  payment,
  replayed: false,
  nowMs: 1000,
});

describe('actionKey', () => {
  it('stays the same when an order read changes the checking state but not the work', () => {
    const later = payIntentReducer(lost, {
      type: 'ORDER_READ',
      order: { ...order, status: 'paying', version: 2 },
    });
    expect(later).not.toBe(lost);
    expect(actionKey(nextAction(later))).toBe(actionKey(nextAction(lost)));
  });

  it('changes with the attempt, so a retry starts a new POST', () => {
    const retry = payIntentReducer(submitting, { type: 'RETRY_LATER', nowMs: 0 });
    expect(actionKey(nextAction(submitting))).toBe('postPayment:key-1:1');
    expect(actionKey(nextAction(retry))).toBe('postPayment:key-1:2');
  });

  it('names the replay with its attempt and the poll with its payment', () => {
    expect(actionKey(nextAction(lost))).toBe('replayAndPollOrder:key-1:2');
    expect(actionKey(nextAction(pending))).toBe('pollPayment:pay_1');
  });

  it('covers the plain actions', () => {
    expect(actionKey({ kind: 'fetchOrder', orderId: 'ord_x' })).toBe('fetchOrder:ord_x');
    expect(actionKey({ kind: 'waitForUser' })).toBe('waitForUser');
    expect(actionKey({ kind: 'authenticate' })).toBe('authenticate');
    expect(actionKey({ kind: 'leave', to: 'sign_in' })).toBe('leave:sign_in');
    expect(actionKey({ kind: 'done' })).toBe('done');
  });
});

describe('storeUpdate', () => {
  const savedHere = { owner: 'student', intent };
  const savedElsewhere = { owner: 'student', intent: { ...intent, orderId: 'ord_other' } };

  it('writes the intent while sending', () => {
    expect(storeUpdate(submitting, 'ord_test1', null)).toEqual({ kind: 'write', intent });
  });

  it('writes the payment id once a 201 told us', () => {
    expect(storeUpdate(pending, 'ord_test1', savedHere)).toEqual({
      kind: 'write',
      intent: { ...intent, paymentId: 'pay_1' },
    });
  });

  it('clears this order’s intent on a final answer', () => {
    const confirmed = payIntentReducer(pending, {
      type: 'PAYMENT_READ',
      payment: { ...payment, status: 'confirmed', version: 2 },
    });
    expect(confirmed.kind).toBe('confirmed');
    expect(storeUpdate(confirmed, 'ord_test1', savedHere)).toEqual({ kind: 'clear' });
  });

  it('clears when a refusal proved the key unused (amount changed)', () => {
    const reloaded = payIntentReducer(submitting, {
      type: 'REJECTED',
      code: 'amount_mismatch',
      rawCode: 'amount_mismatch',
    });
    expect(storeUpdate(reloaded, 'ord_test1', savedHere)).toEqual({ kind: 'clear' });
  });

  it('leaves another order’s intent alone', () => {
    const expired = run({ type: 'ORDER_READ', order: { ...order, status: 'expired' } });
    expect(storeUpdate(expired, 'ord_test1', savedElsewhere)).toEqual({ kind: 'none' });
  });

  it('does nothing before anything was sent and nothing is stored', () => {
    expect(storeUpdate(initialPayIntent('ord_test1'), 'ord_test1', null)).toEqual({
      kind: 'none',
    });
  });

  it('keeps the intent when blocked (signed out mid-payment)', () => {
    const blocked = payIntentReducer(lost, { type: 'BLOCKED', by: 'signed_out' });
    expect(storeUpdate(blocked, 'ord_test1', savedHere)).toEqual({ kind: 'write', intent });
  });
});

describe('resultHaptic', () => {
  it('buzzes success only for confirmed', () => {
    const confirmed = payIntentReducer(pending, {
      type: 'PAYMENT_READ',
      payment: { ...payment, status: 'confirmed', version: 2 },
    });
    expect(resultHaptic(confirmed)).toBe('success');
  });

  it('buzzes error for declined and failed', () => {
    const declined = payIntentReducer(pending, {
      type: 'PAYMENT_READ',
      payment: { ...payment, status: 'declined', version: 2 },
    });
    const failed = payIntentReducer(submitting, {
      type: 'REJECTED',
      code: 'payments_disabled',
      rawCode: 'payments_disabled',
    });
    expect(resultHaptic(declined)).toBe('error');
    expect(resultHaptic(failed)).toBe('error');
  });

  it('stays silent while the outcome is open', () => {
    expect(resultHaptic(submitting)).toBeNull();
    expect(resultHaptic(lost)).toBeNull();
  });
});

describe('authOutcome', () => {
  it('confirms on success', () => {
    expect(authOutcome({ success: true })).toBe('confirmed');
  });

  it.each(['not_enrolled', 'passcode_not_set', 'not_available'] as const)(
    'falls back to the in-app confirm on %s',
    (error) => {
      expect(authOutcome({ success: false, error })).toBe('noScreenLock');
    },
  );

  it.each([
    'user_cancel',
    'system_cancel',
    'app_cancel',
    'lockout',
    'authentication_failed',
  ] as const)('treats %s as cancelled', (error) => {
    expect(authOutcome({ success: false, error })).toBe('cancelled');
  });
});

describe('orderPollMs', () => {
  const half = () => 0.5;

  it('polls every 2 s while someone else is paying', () => {
    const busy = run({ type: 'ORDER_READ', order: { ...order, status: 'paying' } });
    expect(orderPollMs(busy, 7, half)).toBe(2000);
  });

  it('polls with growing pauses while a lost answer is replayed', () => {
    expect(orderPollMs(lost, 0, half)).toBe(750); // ~1 s
    expect(orderPollMs(lost, 1, half)).toBe(1500); // ~2 s
    expect(orderPollMs(lost, 2, half)).toBe(3000); // ~4 s
    expect(orderPollMs(lost, 9, half)).toBe(3750); // ~5 s, the cap
  });

  it('does not poll the order once our payment id is known (the payment is polled)', () => {
    expect(orderPollMs(pending, 3, half)).toBe(false);
  });

  it('does not poll during review or after the end', () => {
    expect(orderPollMs(run({ type: 'ORDER_READ', order }), 3, half)).toBe(false);
    expect(orderPollMs(initialPayIntent('ord_test1'), 0, half)).toBe(false);
  });
});
