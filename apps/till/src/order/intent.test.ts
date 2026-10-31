import type { Order } from '@mensa/api';
import { describe, expect, it } from 'vitest';
import {
  canRetry,
  failureFor,
  flowOrderId,
  IDLE,
  orderIntentReducer,
  orderOnScreen,
  orderProblemToEvent,
  sendKey,
  stateForOrder,
  type OrderEvent,
  type OrderIntentState,
} from './intent';
import { sampleOrder } from './sampleOrder';

const items = [
  { itemId: 'i_kaffee', quantity: 2 },
  { itemId: 'i_suppe', quantity: 1 },
];
const creating: OrderIntentState = { kind: 'creating', key: 'k1', items, attempt: 1 };
const lost: OrderIntentState = { ...creating, kind: 'failed', reason: { kind: 'lost' } };
const open: OrderIntentState = { kind: 'open', order: sampleOrder };

const problem = (code: string, status: number, retryable = false) => ({ code, status, retryable });

describe('RING_UP', () => {
  it('idle → creating with the key and items, attempt 1', () => {
    expect(orderIntentReducer(IDLE, { type: 'RING_UP', items, key: 'k1' })).toEqual(creating);
  });

  it('is ignored while creating (a double tap sends one POST)', () => {
    expect(orderIntentReducer(creating, { type: 'RING_UP', items, key: 'k2' })).toBe(creating);
  });

  it('is ignored while an order is open or a failure is shown', () => {
    expect(orderIntentReducer(open, { type: 'RING_UP', items, key: 'k2' })).toBe(open);
    expect(orderIntentReducer(lost, { type: 'RING_UP', items, key: 'k2' })).toBe(lost);
  });

  it('refuses an empty order and an empty key', () => {
    expect(orderIntentReducer(IDLE, { type: 'RING_UP', items: [], key: 'k1' })).toBe(IDLE);
    expect(orderIntentReducer(IDLE, { type: 'RING_UP', items, key: '' })).toBe(IDLE);
  });
});

describe('CREATED', () => {
  it('creating → open with the order', () => {
    expect(orderIntentReducer(creating, { type: 'CREATED', order: sampleOrder })).toEqual(open);
  });

  it('is ignored outside creating (a late answer after Discard)', () => {
    expect(orderIntentReducer(IDLE, { type: 'CREATED', order: sampleOrder })).toBe(IDLE);
    expect(orderIntentReducer(lost, { type: 'CREATED', order: sampleOrder })).toBe(lost);
  });
});

describe('LOST', () => {
  it('creating → failed (lost), keeping the SAME key and items', () => {
    expect(orderIntentReducer(creating, { type: 'LOST' })).toEqual(lost);
  });

  it('is ignored outside creating', () => {
    expect(orderIntentReducer(open, { type: 'LOST' })).toBe(open);
  });
});

describe('REJECTED', () => {
  const reject = (code: string, status: number, retryable = false): OrderEvent => ({
    type: 'REJECTED',
    problem: problem(code, status, retryable),
  });

  it('400 invalid_request → failed (notOnMenu)', () => {
    expect(orderIntentReducer(creating, reject('invalid_request', 400))).toEqual({
      ...lost,
      reason: { kind: 'notOnMenu' },
    });
  });

  it('422 idempotency_mismatch → failed (keyMismatch)', () => {
    expect(orderIntentReducer(creating, reject('idempotency_mismatch', 422))).toEqual({
      ...lost,
      reason: { kind: 'keyMismatch' },
    });
  });

  it('403 forbidden → failed with the code shown', () => {
    expect(orderIntentReducer(creating, reject('forbidden', 403))).toEqual({
      ...lost,
      reason: { kind: 'problem', code: 'forbidden', status: 403, retryable: false },
    });
  });

  it('503 unavailable (after the client gave up) → failed, retryable', () => {
    expect(orderIntentReducer(creating, reject('unavailable', 503, true))).toEqual({
      ...lost,
      reason: { kind: 'problem', code: 'unavailable', status: 503, retryable: true },
    });
  });

  it('is ignored outside creating', () => {
    expect(orderIntentReducer(IDLE, reject('forbidden', 403))).toBe(IDLE);
  });
});

describe('RETRY', () => {
  it('after a lost answer: creating with the SAME key, attempt + 1', () => {
    expect(orderIntentReducer(lost, { type: 'RETRY', freshKey: 'k2' })).toEqual({
      ...creating,
      attempt: 2,
    });
  });

  it('after a key mismatch: creating with the fresh key (the old one is burnt)', () => {
    const mismatch: OrderIntentState = { ...lost, reason: { kind: 'keyMismatch' } };
    expect(orderIntentReducer(mismatch, { type: 'RETRY', freshKey: 'k2' })).toEqual({
      kind: 'creating',
      key: 'k2',
      items,
      attempt: 2,
    });
  });

  it('after an item not on the menu: ignored (the same basket would be refused again)', () => {
    const notOnMenu: OrderIntentState = { ...lost, reason: { kind: 'notOnMenu' } };
    expect(orderIntentReducer(notOnMenu, { type: 'RETRY', freshKey: 'k2' })).toBe(notOnMenu);
  });

  it('after a refusal that is not retryable: ignored', () => {
    const forbidden: OrderIntentState = {
      ...lost,
      reason: { kind: 'problem', code: 'forbidden', status: 403, retryable: false },
    };
    expect(orderIntentReducer(forbidden, { type: 'RETRY', freshKey: 'k2' })).toBe(forbidden);
  });

  it('is ignored outside failed', () => {
    expect(orderIntentReducer(creating, { type: 'RETRY', freshKey: 'k2' })).toBe(creating);
  });
});

describe('DISCARD', () => {
  it('failed → idle', () => {
    expect(orderIntentReducer(lost, { type: 'DISCARD' })).toEqual(IDLE);
  });

  it('is ignored while creating (no Discard while a POST is out) and while open', () => {
    expect(orderIntentReducer(creating, { type: 'DISCARD' })).toBe(creating);
    expect(orderIntentReducer(open, { type: 'DISCARD' })).toBe(open);
  });
});

describe('NEW_ORDER', () => {
  it('open → idle', () => {
    expect(orderIntentReducer(open, { type: 'NEW_ORDER' })).toEqual(IDLE);
  });

  it('is ignored while creating or failed', () => {
    expect(orderIntentReducer(creating, { type: 'NEW_ORDER' })).toBe(creating);
    expect(orderIntentReducer(lost, { type: 'NEW_ORDER' })).toBe(lost);
  });
});

describe('failureFor', () => {
  it.each([
    ['invalid_request', 400, { kind: 'notOnMenu' }],
    ['idempotency_mismatch', 422, { kind: 'keyMismatch' }],
    ['unauthorized', 401, { kind: 'problem', code: 'unauthorized', status: 401, retryable: false }],
    ['forbidden', 403, { kind: 'problem', code: 'forbidden', status: 403, retryable: false }],
    [
      'unknown_candidate',
      403,
      { kind: 'problem', code: 'unknown_candidate', status: 403, retryable: false },
    ],
  ] as const)('%s → %j', (code, status, expected) => {
    expect(failureFor(problem(code, status))).toEqual(expected);
  });
});

describe('canRetry', () => {
  it('yes for a lost answer and a key mismatch, no for an item not on the menu', () => {
    expect(canRetry({ kind: 'lost' })).toBe(true);
    expect(canRetry({ kind: 'keyMismatch' })).toBe(true);
    expect(canRetry({ kind: 'notOnMenu' })).toBe(false);
  });

  it('for any other refusal, what the server says', () => {
    expect(canRetry({ kind: 'problem', code: 'unavailable', status: 503, retryable: true })).toBe(
      true,
    );
    expect(canRetry({ kind: 'problem', code: 'forbidden', status: 403, retryable: false })).toBe(
      false,
    );
  });
});

describe('orderProblemToEvent', () => {
  it.each([
    ['no answer (network)', problem('connection_dropped', 0, true)],
    ['our own time limit', problem('timeout', 0, true)],
    ['aborted', problem('aborted', 0, true)],
    ['the server’s 502 connection_dropped', problem('connection_dropped', 502, true)],
    ['the server’s 504 timeout', problem('timeout', 504, true)],
  ])('%s → LOST', (_name, p) => {
    expect(orderProblemToEvent(p)).toEqual({ type: 'LOST' });
  });

  it.each([
    problem('invalid_request', 400),
    problem('idempotency_mismatch', 422),
    problem('forbidden', 403),
    problem('unavailable', 503, true),
  ])('$code → REJECTED', (p) => {
    expect(orderProblemToEvent(p)).toEqual({ type: 'REJECTED', problem: p });
  });
});

describe('sendKey', () => {
  it('is key:attempt while creating, so a retry (attempt + 1) sends again', () => {
    expect(sendKey(creating)).toBe('k1:1');
    expect(sendKey({ ...creating, attempt: 2 })).toBe('k1:2');
  });

  it('is null when there is nothing to send', () => {
    expect(sendKey(IDLE)).toBeNull();
    expect(sendKey(lost)).toBeNull();
    expect(sendKey(open)).toBeNull();
  });
});

// S4: the states after `open`. The reads below are the same order at later versions, as the
// poll of GET /orders/{id} returns them (live on 31 Oct: open v1 → paying v2 → paid v3; an
// expired order keeps its version).
const read = (status: Order['status'], version: number, extra: Partial<Order> = {}): Order => ({
  ...sampleOrder,
  status,
  version,
  ...extra,
});
const payingRead = read('paying', 2, { paymentId: 'pay_1' });
const paidRead = read('paid', 3, { paymentId: 'pay_1' });
const paying: OrderIntentState = { kind: 'paying', order: payingRead };
const paid: OrderIntentState = { kind: 'paid', order: paidRead };
const expired: OrderIntentState = { kind: 'expired', order: read('expired', 1) };
const orderRead = (order: Order): OrderEvent => ({ type: 'ORDER_READ', order });

describe('ORDER_READ: the status decides', () => {
  it('open → paying when a payment is being checked', () => {
    expect(orderIntentReducer(open, orderRead(payingRead))).toEqual(paying);
  });

  it('paying → paid', () => {
    expect(orderIntentReducer(paying, orderRead(paidRead))).toEqual(paid);
  });

  it('open → paid in one step (the paying read fell between two polls)', () => {
    expect(orderIntentReducer(open, orderRead(paidRead))).toEqual(paid);
  });

  it('open → expired by the server’s word, at the SAME version', () => {
    const sameVersion = read('expired', 1);
    expect(orderIntentReducer(open, orderRead(sameVersion))).toEqual({
      kind: 'expired',
      order: sameVersion,
    });
  });

  it('open → open with the newer read (no notice)', () => {
    const again = read('open', 1, { expiresAt: '2026-10-31T10:05:00Z' });
    expect(orderIntentReducer(open, orderRead(again))).toEqual({ kind: 'open', order: again });
  });

  it('paid → paid with a newer read; it stays paid', () => {
    const later = read('paid', 4, { paymentId: 'pay_1' });
    expect(orderIntentReducer(paid, orderRead(later))).toEqual({ kind: 'paid', order: later });
  });

  it('expired → paying or paid: a payment came in during the last second, and the server wins', () => {
    expect(orderIntentReducer(expired, orderRead(payingRead))).toEqual(paying);
    expect(orderIntentReducer(expired, orderRead(paidRead))).toEqual(paid);
  });

  it('expired → open is ignored: the countdown already said so, the server has not flipped yet', () => {
    expect(orderIntentReducer(expired, orderRead(read('open', 1)))).toBe(expired);
    expect(orderIntentReducer(expired, orderRead(read('open', 2)))).toBe(expired);
  });

  it('is ignored outside the order states', () => {
    expect(orderIntentReducer(IDLE, orderRead(payingRead))).toBe(IDLE);
    expect(orderIntentReducer(creating, orderRead(payingRead))).toBe(creating);
    expect(orderIntentReducer(lost, orderRead(payingRead))).toBe(lost);
  });

  it('is ignored for another order (an old screen’s late answer)', () => {
    const other = read('paid', 9, { id: 'ord_other' });
    expect(orderIntentReducer(open, orderRead(other))).toBe(open);
    expect(orderIntentReducer(paying, orderRead(other))).toBe(paying);
  });
});

describe('ORDER_READ: the version guard', () => {
  it('a LOWER version is a stale read: same state object', () => {
    expect(orderIntentReducer(paying, orderRead(read('open', 1)))).toBe(paying);
    expect(orderIntentReducer(paid, orderRead(payingRead))).toBe(paid);
    expect(orderIntentReducer(paid, orderRead(read('open', 1)))).toBe(paid);
  });

  it('an EQUAL version is accepted (an expiring order keeps its version)', () => {
    const payingAgain = read('paying', 2, { paymentId: 'pay_1' });
    expect(orderIntentReducer(paying, orderRead(payingAgain))).toEqual({
      kind: 'paying',
      order: payingAgain,
    });
  });

  it('a HIGHER version is accepted', () => {
    expect(orderIntentReducer(paying, orderRead(paidRead))).toEqual(paid);
  });

  it('the very same order object changes nothing', () => {
    expect(orderIntentReducer(open, orderRead(sampleOrder))).toBe(open);
  });
});

describe('ORDER_READ: a declined payment', () => {
  const freeAgain = read('open', 3, { paymentId: null });

  it('paying → open with the notice', () => {
    expect(orderIntentReducer(paying, orderRead(freeAgain))).toEqual({
      kind: 'open',
      order: freeAgain,
      declinedOnce: true,
    });
  });

  it('the notice stays on re-reads while open, and goes with the next change', () => {
    const declined = orderIntentReducer(paying, orderRead(freeAgain));
    const reread = orderIntentReducer(declined, orderRead(read('open', 3, { paymentId: null })));
    expect(reread).toMatchObject({ kind: 'open', declinedOnce: true });
    const secondTry = orderIntentReducer(
      reread,
      orderRead(read('paying', 4, { paymentId: 'pay_2' })),
    );
    expect(secondTry).toEqual({ kind: 'paying', order: read('paying', 4, { paymentId: 'pay_2' }) });
    const paidNow = orderIntentReducer(
      secondTry,
      orderRead(read('paid', 5, { paymentId: 'pay_2' })),
    );
    expect(paidNow.kind).toBe('paid');
  });

  it('a declined payment whose order has run out of time: open, then TIMED_OUT → expired', () => {
    const declined = orderIntentReducer(paying, orderRead(freeAgain));
    expect(orderIntentReducer(declined, { type: 'TIMED_OUT', orderId: sampleOrder.id })).toEqual({
      kind: 'expired',
      order: freeAgain,
    });
  });
});

describe('TIMED_OUT', () => {
  const timedOut: OrderEvent = { type: 'TIMED_OUT', orderId: sampleOrder.id };

  it('open → expired, keeping the order', () => {
    expect(orderIntentReducer(open, timedOut)).toEqual({ kind: 'expired', order: sampleOrder });
  });

  it('is ignored while paying: a pending payment holds the order past expiresAt', () => {
    expect(orderIntentReducer(paying, timedOut)).toBe(paying);
  });

  it('is ignored when paid, already expired, or idle', () => {
    expect(orderIntentReducer(paid, timedOut)).toBe(paid);
    expect(orderIntentReducer(expired, timedOut)).toBe(expired);
    expect(orderIntentReducer(IDLE, timedOut)).toBe(IDLE);
  });

  it('is ignored for another order', () => {
    expect(orderIntentReducer(open, { type: 'TIMED_OUT', orderId: 'ord_other' })).toBe(open);
  });
});

describe('RESUME', () => {
  const resuming: OrderIntentState = { kind: 'resuming', orderId: sampleOrder.id };

  it('idle → resuming with the saved order id', () => {
    expect(orderIntentReducer(IDLE, { type: 'RESUME', orderId: sampleOrder.id })).toEqual(resuming);
  });

  it('is ignored unless idle, and for an empty id', () => {
    expect(orderIntentReducer(open, { type: 'RESUME', orderId: 'ord_x' })).toBe(open);
    expect(orderIntentReducer(creating, { type: 'RESUME', orderId: 'ord_x' })).toBe(creating);
    expect(orderIntentReducer(IDLE, { type: 'RESUME', orderId: '' })).toBe(IDLE);
  });

  it('the first read decides the state, whatever its status', () => {
    expect(orderIntentReducer(resuming, orderRead(sampleOrder))).toEqual(open);
    expect(orderIntentReducer(resuming, orderRead(payingRead))).toEqual(paying);
    expect(orderIntentReducer(resuming, orderRead(paidRead))).toEqual(paid);
    expect(orderIntentReducer(resuming, orderRead(read('expired', 1)))).toEqual(expired);
  });

  it('a read of another order is ignored', () => {
    expect(orderIntentReducer(resuming, orderRead(read('open', 1, { id: 'ord_x' })))).toBe(
      resuming,
    );
  });

  it('TIMED_OUT is ignored until the order is known', () => {
    expect(orderIntentReducer(resuming, { type: 'TIMED_OUT', orderId: sampleOrder.id })).toBe(
      resuming,
    );
  });
});

describe('NEW_ORDER from the S4 states', () => {
  it.each<[string, OrderIntentState]>([
    ['paying', paying],
    ['paid', paid],
    ['expired', expired],
    ['resuming', { kind: 'resuming', orderId: sampleOrder.id }],
  ])('%s → idle', (_name, state) => {
    expect(orderIntentReducer(state, { type: 'NEW_ORDER' })).toEqual(IDLE);
  });
});

describe('flowOrderId', () => {
  it('the order shown, or about to be', () => {
    expect(flowOrderId(open)).toBe(sampleOrder.id);
    expect(flowOrderId(paying)).toBe(sampleOrder.id);
    expect(flowOrderId(paid)).toBe(sampleOrder.id);
    expect(flowOrderId(expired)).toBe(sampleOrder.id);
    expect(flowOrderId({ kind: 'resuming', orderId: 'ord_r' })).toBe('ord_r');
  });

  it('null without an order', () => {
    expect(flowOrderId(IDLE)).toBeNull();
    expect(flowOrderId(creating)).toBeNull();
    expect(flowOrderId(lost)).toBeNull();
  });
});

describe('stateForOrder', () => {
  it.each(['open', 'paying', 'paid', 'expired'] as const)('%s → %s', (status) => {
    const order = read(status, 1);
    expect(stateForOrder(order)).toEqual({ kind: status, order });
  });
});

describe('orderOnScreen', () => {
  it('the flow’s state when it holds this order (it knows the notice and the timeout)', () => {
    const declined: OrderIntentState = { kind: 'open', order: sampleOrder, declinedOnce: true };
    expect(orderOnScreen(declined, sampleOrder.id, read('open', 1))).toEqual({
      state: declined,
      held: true,
    });
    expect(orderOnScreen(expired, sampleOrder.id, read('open', 1))).toEqual({
      state: expired,
      held: true,
    });
  });

  it('while resuming: the read’s own status, held', () => {
    expect(
      orderOnScreen({ kind: 'resuming', orderId: sampleOrder.id }, sampleOrder.id, paidRead),
    ).toEqual({ state: paid, held: true });
  });

  it('not held (a URL typed into the browser): the read’s own status', () => {
    expect(orderOnScreen(IDLE, sampleOrder.id, payingRead)).toEqual({
      state: paying,
      held: false,
    });
  });

  it('null with nothing read yet, or a read of another order', () => {
    expect(orderOnScreen(IDLE, sampleOrder.id, undefined)).toBeNull();
    expect(orderOnScreen({ kind: 'resuming', orderId: 'ord_r' }, 'ord_r', undefined)).toBeNull();
    expect(orderOnScreen(IDLE, 'ord_x', sampleOrder)).toBeNull();
  });
});
