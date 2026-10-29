import { describe, expect, it } from 'vitest';

import { cents } from './money';
import {
  MAX_SUBMIT_ATTEMPTS,
  checkingPhase,
  initialPayIntent,
  intentToPersist,
  isFinal,
  nextAction,
  payIntentReducer,
  payProblemToEvent,
  resumePayIntent,
  type CheckingState,
  type OrderRead,
  type PayIntentEvent,
  type PayIntentState,
  type PaymentRead,
  type Problem,
} from './payIntent';

const NOW = 1_000_000; // server time in ms, any fixed number works
const KEY = 'key-1';

function order(overrides: Partial<OrderRead> = {}): OrderRead {
  return {
    id: 'ord-1',
    status: 'open',
    amountCents: cents(340),
    expiresAt: '2026-10-29T10:05:00Z',
    version: 1,
    ...overrides,
  };
}

function payment(overrides: Partial<PaymentRead> = {}): PaymentRead {
  return {
    id: 'pay-1',
    orderId: 'ord-1',
    status: 'pending',
    amountCents: cents(340),
    version: 1,
    ...overrides,
  };
}

// Plays events one after another, like the app dispatching them.
function play(state: PayIntentState, ...events: PayIntentEvent[]): PayIntentState {
  return events.reduce(payIntentReducer, state);
}

// The state right after the student confirmed: a POST is about to go out.
function submitting(): PayIntentState {
  return play(
    initialPayIntent('ord-1'),
    { type: 'ORDER_READ', order: order() },
    { type: 'PAY_TAPPED' },
    { type: 'SUBMIT', key: KEY },
  );
}

// The state after the first POST's answer was lost.
function checking(): CheckingState {
  const state = play(submitting(), { type: 'LOST', nowMs: NOW });
  if (state.kind !== 'checking') throw new Error('expected checking');
  return state;
}

// The intent of a state that has one (fails the test otherwise).
function intentOf(state: PayIntentState) {
  if (state.kind !== 'submitting' && state.kind !== 'checking') throw new Error('no intent');
  return state.intent;
}

function problem(code: string, status: number, retryable = false): Problem {
  return { code, status, retryable };
}

// Feeds an error answer of the pay POST through the classifier into the reducer.
function answer(state: PayIntentState, p: Problem): PayIntentState {
  return payIntentReducer(state, payProblemToEvent(p, NOW));
}

describe('before paying', () => {
  it('starts by loading the order', () => {
    expect(initialPayIntent('ord-1')).toEqual({
      kind: 'loadingOrder',
      orderId: 'ord-1',
      retiredKey: null,
    });
  });

  it('shows review for an open order', () => {
    const state = play(initialPayIntent('ord-1'), { type: 'ORDER_READ', order: order() });
    expect(state).toEqual({ kind: 'review', order: order(), requiresNewKey: false });
  });

  it.each<[OrderRead['status'], PayIntentState['kind']]>([
    ['paying', 'orderBusy'],
    ['paid', 'failed'],
    ['expired', 'expired'],
  ])('a loaded %s order leads to %s', (status, kind) => {
    const state = play(initialPayIntent('ord-1'), { type: 'ORDER_READ', order: order({ status }) });
    expect(state.kind).toBe(kind);
  });

  it('fails with the code shown when the order cannot be loaded', () => {
    const state = answer(initialPayIntent('ord-1'), problem('not_found', 404));
    expect(state).toEqual({
      kind: 'failed',
      orderId: 'ord-1',
      reason: 'not_found',
      code: 'not_found',
    });
  });

  it('opens the biometric prompt on Pay, and goes back on cancel', () => {
    const review = play(initialPayIntent('ord-1'), { type: 'ORDER_READ', order: order() });
    const auth = payIntentReducer(review, { type: 'PAY_TAPPED' });
    expect(auth).toEqual({ kind: 'authenticating', order: order(), retiredKey: null });
    expect(payIntentReducer(auth, { type: 'AUTH_CANCELLED' })).toEqual(review);
  });

  it('SUBMIT creates the intent with the key and the amount the student saw', () => {
    expect(submitting()).toEqual({
      kind: 'submitting',
      intent: { key: KEY, orderId: 'ord-1', amountCents: 340 },
      attempt: 1,
    });
  });

  it('ignores a second Pay tap while the prompt is open', () => {
    const auth = play(
      initialPayIntent('ord-1'),
      { type: 'ORDER_READ', order: order() },
      { type: 'PAY_TAPPED' },
    );
    expect(payIntentReducer(auth, { type: 'PAY_TAPPED' })).toBe(auth);
  });

  it('review keeps the newer order and ignores a stale one', () => {
    const review = play(initialPayIntent('ord-1'), {
      type: 'ORDER_READ',
      order: order({ version: 2 }),
    });
    expect(payIntentReducer(review, { type: 'ORDER_READ', order: order({ version: 1 }) })).toBe(
      review,
    );
  });

  // An order can die while the student is still looking at the price (5-minute expiry,
  // or another student scanned the same QR). Review must leave, not keep offering Pay.
  it.each<[OrderRead['status'], PayIntentState['kind']]>([
    ['expired', 'expired'],
    ['paying', 'orderBusy'],
    ['paid', 'failed'],
  ])('review leaves when a newer read says the order is %s', (status, kind) => {
    const review = play(initialPayIntent('ord-1'), { type: 'ORDER_READ', order: order() });
    const state = payIntentReducer(review, {
      type: 'ORDER_READ',
      order: order({ status, version: 1 }), // same version: expiry does not bump it
    });
    expect(state.kind).toBe(kind);
  });

  it('review keeps the retired key when it leaves for orderBusy', () => {
    const review = play(submitting(), {
      type: 'REJECTED',
      code: 'amount_mismatch',
      rawCode: 'amount_mismatch',
    });
    const reloaded = payIntentReducer(review, { type: 'ORDER_READ', order: order({ version: 2 }) });
    expect(reloaded).toMatchObject({ kind: 'review', requiresNewKey: true, retiredKey: KEY });
    const busy = payIntentReducer(reloaded, {
      type: 'ORDER_READ',
      order: order({ status: 'paying', version: 3 }),
    });
    expect(busy).toMatchObject({ kind: 'orderBusy', retiredKey: KEY });
  });

  it('the biometric prompt is abandoned when the order expires underneath it', () => {
    const auth = play(
      initialPayIntent('ord-1'),
      { type: 'ORDER_READ', order: order() },
      { type: 'PAY_TAPPED' },
    );
    const state = payIntentReducer(auth, {
      type: 'ORDER_READ',
      order: order({ status: 'expired' }),
    });
    expect(state).toEqual({ kind: 'expired', orderId: 'ord-1' });
    // A late SUBMIT from the prompt changes nothing: the flow has ended.
    expect(payIntentReducer(state, { type: 'SUBMIT', key: KEY })).toBe(state);
  });
});

// One test per row of the PLAN 4.1 table: the answer to the FIRST POST (state `submitting`).
describe('server answers to the pay POST', () => {
  it('201 pending → checking, with our payment id, checking clock started', () => {
    const state = payIntentReducer(submitting(), {
      type: 'SUBMITTED',
      payment: payment(),
      replayed: false,
      nowMs: NOW,
    });
    expect(state).toMatchObject({
      kind: 'checking',
      paymentId: 'pay-1',
      checkingSince: NOW,
      attempt: 1,
    });
  });

  it('201 confirmed → confirmed', () => {
    const p = payment({ status: 'confirmed' });
    const state = payIntentReducer(submitting(), {
      type: 'SUBMITTED',
      payment: p,
      replayed: false,
      nowMs: NOW,
    });
    expect(state).toMatchObject({ kind: 'confirmed', payment: p });
  });

  it('201 declined → declined', () => {
    const p = payment({ status: 'declined' });
    const state = payIntentReducer(submitting(), {
      type: 'SUBMITTED',
      payment: p,
      replayed: false,
      nowMs: NOW,
    });
    expect(state).toMatchObject({ kind: 'declined', payment: p });
  });

  it('201 with Idempotent-Replayed: true → exactly the same as without', () => {
    const p = payment({ status: 'confirmed' });
    const fresh = payIntentReducer(submitting(), {
      type: 'SUBMITTED',
      payment: p,
      replayed: false,
      nowMs: NOW,
    });
    const replayed = payIntentReducer(submitting(), {
      type: 'SUBMITTED',
      payment: p,
      replayed: true,
      nowMs: NOW,
    });
    expect(replayed).toEqual(fresh);
  });

  it('503 unavailable → stay submitting, same intent, attempt + 1', () => {
    const before = submitting();
    const after = answer(before, problem('unavailable', 503, true));
    expect(after).toMatchObject({ kind: 'submitting', attempt: 2 });
    expect(intentOf(after)).toBe(intentOf(before)); // same object, so the same key
  });

  it('503 payments_disabled → failed', () => {
    expect(answer(submitting(), problem('payments_disabled', 503))).toEqual({
      kind: 'failed',
      orderId: 'ord-1',
      reason: 'payments_disabled',
      code: 'payments_disabled',
    });
  });

  it.each([
    ['502 connection_dropped', problem('connection_dropped', 502, true)],
    ['504 timeout', problem('timeout', 504, true)],
  ])('%s → checking (outcome unknown, never failed)', (_name, p) => {
    expect(answer(submitting(), p)).toMatchObject({
      kind: 'checking',
      paymentId: null,
      attempt: 2,
      checkingSince: NOW,
    });
  });

  it('no response at all (abort, offline) → checking', () => {
    expect(payIntentReducer(submitting(), { type: 'LOST', nowMs: NOW })).toMatchObject({
      kind: 'checking',
      checkingSince: NOW,
    });
  });

  it.each([
    ['401 session_expired (re-login failed)', problem('session_expired', 401)],
    ['401 unauthorized', problem('unauthorized', 401)],
  ])('%s → blocked: sign in, the open intent is kept for resume', (_name, p) => {
    expect(answer(submitting(), p)).toEqual({
      kind: 'blocked',
      by: 'signed_out',
      orderId: 'ord-1',
      resume: { key: KEY, orderId: 'ord-1', amountCents: 340 },
    });
  });

  it('409 order_expired → expired', () => {
    expect(answer(submitting(), problem('order_expired', 409))).toEqual({
      kind: 'expired',
      orderId: 'ord-1',
    });
  });

  it('409 order_payment_in_progress → orderBusy, our key retired', () => {
    expect(answer(submitting(), problem('order_payment_in_progress', 409))).toEqual({
      kind: 'orderBusy',
      orderId: 'ord-1',
      order: null,
      retiredKey: KEY,
    });
  });

  it('409 order_already_paid → failed (paid by someone else)', () => {
    expect(answer(submitting(), problem('order_already_paid', 409))).toMatchObject({
      kind: 'failed',
      reason: 'order_already_paid',
    });
  });

  it('409 amount_mismatch → reload the order, then review that requires a new key', () => {
    const reloading = answer(submitting(), problem('amount_mismatch', 409));
    expect(reloading).toEqual({ kind: 'loadingOrder', orderId: 'ord-1', retiredKey: KEY });
    const newOrder = order({ amountCents: cents(390), version: 2 });
    expect(payIntentReducer(reloading, { type: 'ORDER_READ', order: newOrder })).toEqual({
      kind: 'review',
      order: newOrder,
      requiresNewKey: true,
      retiredKey: KEY,
    });
  });

  it('422 idempotency_mismatch → failed', () => {
    expect(answer(submitting(), problem('idempotency_mismatch', 422))).toMatchObject({
      kind: 'failed',
      reason: 'idempotency_mismatch',
    });
  });

  it('426 app_version_unsupported → blocked: update required, intent kept', () => {
    expect(answer(submitting(), problem('app_version_unsupported', 426))).toMatchObject({
      kind: 'blocked',
      by: 'update_required',
      resume: { key: KEY },
    });
  });

  it.each([
    ['404 not_found', problem('not_found', 404), 'not_found'],
    ['403 forbidden', problem('forbidden', 403), 'forbidden'],
    ['400 invalid_request', problem('invalid_request', 400), 'invalid_request'],
  ])('%s → failed', (_name, p, reason) => {
    expect(answer(submitting(), p)).toEqual({
      kind: 'failed',
      orderId: 'ord-1',
      reason,
      code: p.code,
    });
  });

  it('unknown 4xx, not retryable → failed "unknown" with the raw code shown', () => {
    expect(answer(submitting(), problem('brand_new_rule', 418))).toEqual({
      kind: 'failed',
      orderId: 'ord-1',
      reason: 'unknown',
      code: 'brand_new_rule',
    });
  });

  it.each([
    ['unknown 5xx', problem('database_on_fire', 500)],
    ['unknown 4xx marked retryable', problem('rate_limited', 429, true)],
  ])('%s → checking, never failed', (_name, p) => {
    expect(answer(submitting(), p).kind).toBe('checking');
  });
});

describe('retries and the attempt counter', () => {
  it('counts up on every unavailable and switches to checking after the last try', () => {
    let state = submitting();
    for (let n = 2; n <= MAX_SUBMIT_ATTEMPTS; n += 1) {
      state = payIntentReducer(state, { type: 'RETRY_LATER', nowMs: NOW });
      expect(state).toMatchObject({ kind: 'submitting', attempt: n });
    }
    state = payIntentReducer(state, { type: 'RETRY_LATER', nowMs: NOW + 1 });
    expect(state).toMatchObject({
      kind: 'checking',
      attempt: MAX_SUBMIT_ATTEMPTS + 1,
      checkingSince: NOW + 1,
    });
  });

  it('a lost answer while checking counts up but keeps the checking clock', () => {
    const state = payIntentReducer(checking(), { type: 'LOST', nowMs: NOW + 20_000 });
    expect(state).toMatchObject({ kind: 'checking', attempt: 3, checkingSince: NOW });
  });

  it('keeps the very same intent object from submit to confirmed', () => {
    const start = submitting();
    if (start.kind !== 'submitting') throw new Error('expected submitting');
    const end = play(
      start,
      { type: 'RETRY_LATER', nowMs: NOW },
      { type: 'LOST', nowMs: NOW },
      { type: 'LOST', nowMs: NOW },
      { type: 'SUBMITTED', payment: payment(), replayed: true, nowMs: NOW },
      { type: 'PAYMENT_READ', payment: payment({ status: 'confirmed', version: 2 }) },
    );
    expect(end.kind).toBe('confirmed');
    expect(end.kind === 'confirmed' && end.intent).toBe(start.intent);
  });
});

describe('checking', () => {
  it('lost answer, then the replay returns 201 Idempotent-Replayed pending → checking with our id', () => {
    const state = payIntentReducer(checking(), {
      type: 'SUBMITTED',
      payment: payment(),
      replayed: true,
      nowMs: NOW + 3_000,
    });
    expect(state).toMatchObject({ kind: 'checking', paymentId: 'pay-1', checkingSince: NOW });
  });

  it('lost answer, then the replay returns 201 Idempotent-Replayed confirmed → confirmed', () => {
    const state = payIntentReducer(checking(), {
      type: 'SUBMITTED',
      payment: payment({ status: 'confirmed' }),
      replayed: true,
      nowMs: NOW,
    });
    expect(state.kind).toBe('confirmed');
  });

  it('turns green only when a read of our payment says confirmed', () => {
    const pending = payIntentReducer(checking(), {
      type: 'SUBMITTED',
      payment: payment(),
      replayed: false,
      nowMs: NOW,
    });
    const stillPending = payIntentReducer(pending, {
      type: 'PAYMENT_READ',
      payment: payment({ version: 2 }),
    });
    expect(stillPending.kind).toBe('checking');
    const done = payIntentReducer(stillPending, {
      type: 'PAYMENT_READ',
      payment: payment({ status: 'confirmed', version: 3 }),
    });
    expect(done.kind).toBe('confirmed');
  });

  it('a stale poll (lower version) is ignored, same object returned', () => {
    const pending = payIntentReducer(checking(), {
      type: 'SUBMITTED',
      payment: payment({ version: 2 }),
      replayed: false,
      nowMs: NOW,
    });
    const after = payIntentReducer(pending, {
      type: 'PAYMENT_READ',
      payment: payment({ status: 'declined', version: 1 }),
    });
    expect(after).toBe(pending);
  });

  it('an equal version is accepted', () => {
    const pending = payIntentReducer(checking(), {
      type: 'SUBMITTED',
      payment: payment({ version: 2 }),
      replayed: false,
      nowMs: NOW,
    });
    const after = payIntentReducer(pending, {
      type: 'PAYMENT_READ',
      payment: payment({ status: 'confirmed', version: 2 }),
    });
    expect(after.kind).toBe('confirmed');
  });

  it('ignores a read of some other payment', () => {
    const pending = payIntentReducer(checking(), {
      type: 'SUBMITTED',
      payment: payment(),
      replayed: false,
      nowMs: NOW,
    });
    const other = payment({ id: 'pay-other', status: 'confirmed', version: 9 });
    expect(payIntentReducer(pending, { type: 'PAYMENT_READ', payment: other })).toBe(pending);
  });

  it('ignores payment reads while we do not know our payment id yet', () => {
    const state = checking();
    const read = payment({ status: 'confirmed' });
    expect(payIntentReducer(state, { type: 'PAYMENT_READ', payment: read })).toBe(state);
  });

  it('an order read that is expired with no payment on it → expired', () => {
    const state = payIntentReducer(checking(), {
      type: 'ORDER_READ',
      order: order({ status: 'expired' }),
    });
    expect(state).toEqual({ kind: 'expired', orderId: 'ord-1' });
  });

  it('an order read that is paying only updates the order (it may be ours or not)', () => {
    const paying = order({ status: 'paying', paymentId: 'pay-x', version: 2 });
    const state = payIntentReducer(checking(), { type: 'ORDER_READ', order: paying });
    expect(state).toMatchObject({ kind: 'checking', order: paying, paymentId: null });
  });

  it('a refusal that proves our key never landed ends checking (409 order_expired)', () => {
    expect(answer(checking(), problem('order_expired', 409)).kind).toBe('expired');
  });

  it.each([
    problem('payments_disabled', 503),
    problem('forbidden', 403),
    problem('invalid_request', 400),
    problem('brand_new_rule', 418),
  ])('a refusal that proves nothing ($code) keeps checking and counts up', (p) => {
    expect(answer(checking(), p)).toMatchObject({ kind: 'checking', attempt: 3 });
  });

  it('503 unavailable while checking counts up and keeps checking', () => {
    expect(answer(checking(), problem('unavailable', 503, true))).toMatchObject({
      kind: 'checking',
      attempt: 3,
    });
  });

  it('signed out while checking keeps the open intent, with the payment id, for resume', () => {
    const pending = payIntentReducer(checking(), {
      type: 'SUBMITTED',
      payment: payment(),
      replayed: false,
      nowMs: NOW,
    });
    expect(answer(pending, problem('unauthorized', 401))).toMatchObject({
      kind: 'blocked',
      resume: { key: KEY, paymentId: 'pay-1' },
    });
  });
});

describe('a new key after amount_mismatch', () => {
  // amount_mismatch → reload → review(requiresNewKey) → Pay tapped.
  function authAfterMismatch(): PayIntentState {
    return play(
      answer(submitting(), problem('amount_mismatch', 409)),
      { type: 'ORDER_READ', order: order({ amountCents: cents(390), version: 2 }) },
      { type: 'PAY_TAPPED' },
    );
  }

  it('refuses a SUBMIT that reuses the old key', () => {
    const auth = authAfterMismatch();
    expect(payIntentReducer(auth, { type: 'SUBMIT', key: KEY })).toBe(auth);
  });

  it('a new key starts a fresh intent with the new amount', () => {
    const state = payIntentReducer(authAfterMismatch(), { type: 'SUBMIT', key: 'key-2' });
    expect(state).toEqual({
      kind: 'submitting',
      intent: { key: 'key-2', orderId: 'ord-1', amountCents: 390 },
      attempt: 1,
    });
  });

  it('cancelling the prompt keeps the new-key requirement', () => {
    const state = payIntentReducer(authAfterMismatch(), { type: 'AUTH_CANCELLED' });
    expect(state).toMatchObject({ kind: 'review', requiresNewKey: true, retiredKey: KEY });
  });
});

describe('orderBusy (someone else is paying)', () => {
  const busy = () => answer(submitting(), problem('order_payment_in_progress', 409));

  it('waits while the order is still paying', () => {
    const paying = order({ status: 'paying', version: 2 });
    expect(payIntentReducer(busy(), { type: 'ORDER_READ', order: paying })).toMatchObject({
      kind: 'orderBusy',
      order: paying,
    });
  });

  it('goes back to review with a new key required when the order opens again', () => {
    const state = payIntentReducer(busy(), { type: 'ORDER_READ', order: order({ version: 3 }) });
    expect(state).toMatchObject({ kind: 'review', requiresNewKey: true, retiredKey: KEY });
  });

  it('fails as already paid when the other payment went through', () => {
    const paid = order({ status: 'paid', version: 3 });
    expect(payIntentReducer(busy(), { type: 'ORDER_READ', order: paid })).toMatchObject({
      kind: 'failed',
      reason: 'order_already_paid',
    });
  });
});

describe('final states', () => {
  it.each<PayIntentState>([
    {
      kind: 'confirmed',
      intent: { key: KEY, orderId: 'ord-1', amountCents: cents(340) },
      payment: payment({ status: 'confirmed' }),
    },
    { kind: 'expired', orderId: 'ord-1' },
    { kind: 'failed', orderId: 'ord-1', reason: 'forbidden', code: 'forbidden' },
  ])('$kind ignores every later event (duplicates, late answers)', (state) => {
    expect(isFinal(state)).toBe(true);
    const late: PayIntentEvent[] = [
      { type: 'SUBMITTED', payment: payment(), replayed: true, nowMs: NOW },
      { type: 'PAYMENT_READ', payment: payment({ status: 'declined', version: 9 }) },
      { type: 'LOST', nowMs: NOW },
      { type: 'BLOCKED', by: 'signed_out' },
    ];
    expect(play(state, ...late)).toBe(state);
  });
});

describe('resume after the app was killed', () => {
  it('resumes into checking with the saved key, replay first', () => {
    const state = resumePayIntent({ key: KEY, orderId: 'ord-1', amountCents: cents(340) }, NOW);
    expect(state).toEqual({
      kind: 'checking',
      intent: { key: KEY, orderId: 'ord-1', amountCents: 340 },
      attempt: 1,
      checkingSince: NOW,
      paymentId: null,
      payment: null,
      order: null,
    });
    expect(nextAction(state)).toEqual({
      kind: 'replayAndPollOrder',
      intent: state.intent,
      attempt: 1,
    });
  });

  it('with a saved payment id it polls that payment', () => {
    const state = resumePayIntent(
      { key: KEY, orderId: 'ord-1', amountCents: cents(340), paymentId: 'pay-1' },
      NOW,
    );
    expect(nextAction(state)).toEqual({ kind: 'pollPayment', paymentId: 'pay-1' });
  });

  it('what is saved before the POST is exactly what resume needs', () => {
    const saved = intentToPersist(submitting());
    expect(saved).toEqual({ key: KEY, orderId: 'ord-1', amountCents: 340 });
    if (saved === null) throw new Error('expected a saved intent');
    expect(resumePayIntent(saved, NOW).intent).toEqual(saved);
  });

  it('nothing is kept before submit or after a final answer', () => {
    expect(intentToPersist(initialPayIntent('ord-1'))).toBeNull();
    expect(intentToPersist({ kind: 'expired', orderId: 'ord-1' })).toBeNull();
  });
});

describe('nextAction', () => {
  it.each<[string, PayIntentState, string]>([
    ['loadingOrder', initialPayIntent('ord-1'), 'fetchOrder'],
    ['review', { kind: 'review', order: order(), requiresNewKey: false }, 'waitForUser'],
    [
      'authenticating',
      { kind: 'authenticating', order: order(), retiredKey: null },
      'authenticate',
    ],
    [
      'orderBusy',
      { kind: 'orderBusy', orderId: 'ord-1', order: null, retiredKey: null },
      'fetchOrder',
    ],
    [
      'blocked',
      { kind: 'blocked', by: 'update_required', orderId: 'ord-1', resume: null },
      'leave',
    ],
    ['failed', { kind: 'failed', orderId: 'ord-1', reason: 'unknown', code: 'x' }, 'done'],
  ])('%s → %s', (_name, state, kind) => {
    expect(nextAction(state).kind).toBe(kind);
  });

  it('submitting → post the payment with the attempt number', () => {
    expect(nextAction(submitting())).toMatchObject({ kind: 'postPayment', attempt: 1 });
  });

  it('blocked by a version gate → leave to update', () => {
    expect(
      nextAction({ kind: 'blocked', by: 'update_required', orderId: 'ord-1', resume: null }),
    ).toEqual({ kind: 'leave', to: 'update' });
  });
});

describe('checkingPhase', () => {
  const state = checking(); // checkingSince = NOW

  it.each<[number, string]>([
    [0, 'checking'],
    [9_999, 'checking'],
    [10_000, 'taking_longer'],
    [44_999, 'taking_longer'],
    [45_000, 'still_checking'],
    [600_000, 'still_checking'],
    [-5_000, 'checking'], // server clock re-synced backwards: stay calm
  ])('after %i ms → %s', (elapsed, phase) => {
    expect(checkingPhase(state, NOW + elapsed)).toBe(phase);
  });
});
