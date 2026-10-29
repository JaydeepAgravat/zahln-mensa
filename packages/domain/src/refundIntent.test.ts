import { describe, expect, it } from 'vitest';

import { cents } from './money';
import type { Problem } from './payIntent';
import {
  initialRefundIntent,
  refundIntentReducer,
  refundProblemToEvent,
  validateRefundAmount,
  type PaymentDetail,
  type RefundIntentEvent,
  type RefundIntentState,
  type RefundRead,
} from './refundIntent';

const KEY = 'refund-key-1';

// A €3.40 payment of which €1.00 was already refunded earlier (refund "old-1").
function detail(overrides: Partial<PaymentDetail> = {}): PaymentDetail {
  return {
    id: 'pay-1',
    version: 1,
    refundableAmountCents: cents(240),
    refunds: [{ id: 'old-1', status: 'completed', amountCents: cents(100) }],
    ...overrides,
  };
}

function refund(overrides: Partial<RefundRead> = {}): RefundRead {
  return { id: 'ref-1', status: 'pending', amountCents: cents(100), ...overrides };
}

function play(state: RefundIntentState, ...events: RefundIntentEvent[]): RefundIntentState {
  return events.reduce(refundIntentReducer, state);
}

// The cashier asked for a €1.00 refund; the POST is about to go out.
function requesting(): RefundIntentState {
  return play(
    initialRefundIntent,
    { type: 'OPEN', payment: detail() },
    { type: 'AMOUNT_CHANGED', amountCents: cents(100) },
    { type: 'REQUEST', key: KEY, note: null },
  );
}

function problem(code: string, status: number, retryable = false): Problem {
  return { code, status, retryable };
}

function answer(state: RefundIntentState, p: Problem): RefundIntentState {
  return refundIntentReducer(state, refundProblemToEvent(p));
}

describe('validateRefundAmount', () => {
  it.each<[number, number, string]>([
    [0, 240, 'zero'],
    [241, 240, 'exceeds'],
    [1, 0, 'exceeds'], // nothing left to refund
    [1, 240, 'ok'],
    [240, 240, 'ok'], // exactly what is left is fine
  ])('%i of %i refundable → %s', (amount, refundable, result) => {
    expect(validateRefundAmount(cents(amount), cents(refundable))).toBe(result);
  });
});

describe('entering an amount', () => {
  it('OPEN shows the form with no amount yet', () => {
    expect(play(initialRefundIntent, { type: 'OPEN', payment: detail() })).toEqual({
      kind: 'entering',
      payment: detail(),
      amountCents: null,
    });
  });

  it('CANCEL closes the form', () => {
    const state = play(
      initialRefundIntent,
      { type: 'OPEN', payment: detail() },
      { type: 'CANCEL' },
    );
    expect(state).toEqual({ kind: 'idle' });
  });

  it.each<[string, number | null]>([
    ['no amount', null],
    ['zero', 0],
    ['more than refundable', 241],
  ])('REQUEST with %s is ignored', (_name, amount) => {
    const entering = play(
      initialRefundIntent,
      { type: 'OPEN', payment: detail() },
      { type: 'AMOUNT_CHANGED', amountCents: amount === null ? null : cents(amount) },
    );
    expect(refundIntentReducer(entering, { type: 'REQUEST', key: KEY, note: null })).toBe(entering);
  });

  it('a valid REQUEST creates the intent with the key and remembers existing refunds', () => {
    expect(requesting()).toEqual({
      kind: 'requesting',
      intent: { key: KEY, paymentId: 'pay-1', amountCents: 100, note: null },
      attempt: 1,
      outcomeUnknown: false,
      existingRefundIds: ['old-1'],
      payment: detail(),
    });
  });

  it('a newer payment read updates what can be refunded', () => {
    const entering = play(initialRefundIntent, { type: 'OPEN', payment: detail() });
    const newer = detail({ version: 2, refundableAmountCents: cents(40) });
    expect(refundIntentReducer(entering, { type: 'PAYMENT_READ', payment: newer })).toMatchObject({
      payment: newer,
    });
  });
});

describe('server answers to the refund POST', () => {
  it('201 pending → pending', () => {
    const state = refundIntentReducer(requesting(), {
      type: 'CREATED',
      refund: refund(),
      replayed: false,
    });
    expect(state).toMatchObject({ kind: 'pending', refund: refund() });
  });

  it('201 completed → completed', () => {
    const done = refund({ status: 'completed' });
    const state = refundIntentReducer(requesting(), {
      type: 'CREATED',
      refund: done,
      replayed: false,
    });
    expect(state).toMatchObject({ kind: 'completed', refund: done });
  });

  it('201 failed → failed "refund_failed"', () => {
    const state = refundIntentReducer(requesting(), {
      type: 'CREATED',
      refund: refund({ status: 'failed' }),
      replayed: false,
    });
    expect(state).toMatchObject({ kind: 'failed', reason: 'refund_failed' });
  });

  it.each<[string, Problem, string]>([
    ['409 refund_exceeds_payment', problem('refund_exceeds_payment', 409), 'exceeds'],
    ['422 payment_not_refundable', problem('payment_not_refundable', 422), 'not_refundable'],
    ['422 refund_window_closed', problem('refund_window_closed', 422), 'window_closed'],
    ['422 idempotency_mismatch', problem('idempotency_mismatch', 422), 'mismatch'],
    ['403 forbidden', problem('forbidden', 403), 'forbidden'],
    ['404 not_found', problem('not_found', 404), 'unknown'],
    ['unknown 4xx', problem('brand_new_rule', 418), 'unknown'],
  ])('%s → failed "%s", raw code kept', (_name, p, reason) => {
    expect(answer(requesting(), p)).toEqual({
      kind: 'failed',
      paymentId: 'pay-1',
      reason,
      code: p.code,
    });
  });

  it('503 unavailable → stay requesting, same key, attempt + 1, outcome still known', () => {
    const state = answer(requesting(), problem('unavailable', 503, true));
    expect(state).toMatchObject({
      kind: 'requesting',
      intent: { key: KEY },
      attempt: 2,
      outcomeUnknown: false,
    });
  });

  it.each([
    ['502 connection_dropped', problem('connection_dropped', 502, true)],
    ['504 timeout', problem('timeout', 504, true)],
    ['unknown 5xx', problem('database_on_fire', 500)],
  ])('%s → stay requesting, same key, outcome unknown', (_name, p) => {
    expect(answer(requesting(), p)).toMatchObject({
      kind: 'requesting',
      intent: { key: KEY },
      attempt: 2,
      outcomeUnknown: true,
    });
  });

  it('no response at all → same as a lost answer', () => {
    expect(refundIntentReducer(requesting(), { type: 'LOST' })).toMatchObject({
      outcomeUnknown: true,
    });
  });

  it('after a lost answer, an unknown refusal keeps requesting (it proves nothing)', () => {
    const lost = refundIntentReducer(requesting(), { type: 'LOST' });
    expect(answer(lost, problem('brand_new_rule', 418))).toMatchObject({
      kind: 'requesting',
      attempt: 3,
    });
  });

  it('after a lost answer, the same-key replay returns 201 → pending', () => {
    const state = play(
      requesting(),
      { type: 'LOST' },
      { type: 'CREATED', refund: refund(), replayed: true },
    );
    expect(state).toMatchObject({ kind: 'pending', refund: refund() });
  });
});

describe('adopting our refund after a lost answer', () => {
  const lost = () => refundIntentReducer(requesting(), { type: 'LOST' });

  it('a new refund with our amount in the payment detail is adopted', () => {
    const read = detail({ version: 2, refunds: [...detail().refunds, refund({ id: 'ref-new' })] });
    expect(refundIntentReducer(lost(), { type: 'PAYMENT_READ', payment: read })).toMatchObject({
      kind: 'pending',
      refund: { id: 'ref-new' },
    });
  });

  it('an older refund with the same amount is not ours', () => {
    // "old-1" is also 100 cents, but it existed before we sent.
    const read = detail({ version: 2 });
    expect(refundIntentReducer(lost(), { type: 'PAYMENT_READ', payment: read })).toMatchObject({
      kind: 'requesting',
      payment: read,
    });
  });

  it('a new refund with a different amount is not ours', () => {
    const read = detail({
      version: 2,
      refunds: [...detail().refunds, refund({ id: 'ref-other', amountCents: cents(50) })],
    });
    expect(refundIntentReducer(lost(), { type: 'PAYMENT_READ', payment: read }).kind).toBe(
      'requesting',
    );
  });

  it('a stale payment read is ignored', () => {
    const state = refundIntentReducer(lost(), {
      type: 'PAYMENT_READ',
      payment: detail({ version: 3 }),
    });
    const stale = detail({ version: 2, refunds: [refund({ id: 'ref-new' })] });
    expect(refundIntentReducer(state, { type: 'PAYMENT_READ', payment: stale })).toBe(state);
  });
});

describe('pending', () => {
  const pending = () =>
    refundIntentReducer(requesting(), { type: 'CREATED', refund: refund(), replayed: false });

  it.each<[RefundRead['status'], string]>([
    ['completed', 'completed'],
    ['failed', 'failed'],
    ['pending', 'pending'],
  ])('a payment read showing our refund %s → %s', (status, kind) => {
    const read = detail({ version: 2, refunds: [refund({ status })] });
    expect(refundIntentReducer(pending(), { type: 'PAYMENT_READ', payment: read }).kind).toBe(kind);
  });

  it('a stale payment read is ignored', () => {
    const state = refundIntentReducer(pending(), {
      type: 'PAYMENT_READ',
      payment: detail({ version: 2, refunds: [refund()] }),
    });
    const stale = detail({ version: 1, refunds: [refund({ status: 'failed' })] });
    expect(refundIntentReducer(state, { type: 'PAYMENT_READ', payment: stale })).toBe(state);
  });
});

describe('final states', () => {
  it('completed ignores late answers, and OPEN starts a new intent', () => {
    const done = refundIntentReducer(requesting(), {
      type: 'CREATED',
      refund: refund({ status: 'completed' }),
      replayed: false,
    });
    expect(
      play(done, { type: 'LOST' }, { type: 'CREATED', refund: refund(), replayed: true }),
    ).toBe(done);
    expect(refundIntentReducer(done, { type: 'OPEN', payment: detail({ version: 2 }) }).kind).toBe(
      'entering',
    );
  });

  it('a new intent after a failure needs a new REQUEST, so a new key', () => {
    const state = play(
      answer(requesting(), problem('refund_exceeds_payment', 409)),
      { type: 'OPEN', payment: detail({ version: 2, refundableAmountCents: cents(50) }) },
      { type: 'AMOUNT_CHANGED', amountCents: cents(50) },
      { type: 'REQUEST', key: 'refund-key-2', note: 'partial' },
    );
    expect(state).toMatchObject({
      kind: 'requesting',
      intent: { key: 'refund-key-2', amountCents: 50, note: 'partial' },
      attempt: 1,
    });
  });
});
