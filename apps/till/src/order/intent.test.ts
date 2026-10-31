import { describe, expect, it } from 'vitest';
import {
  canRetry,
  failureFor,
  IDLE,
  orderIntentReducer,
  orderProblemToEvent,
  sendKey,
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
