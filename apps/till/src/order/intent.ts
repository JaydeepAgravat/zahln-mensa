// The till's order intent: from "Ring up" to an order with a QR code, as a pure reducer in the
// style of the student's pay reducer (ADR-003). It never fetches, stores or creates keys; it
// only answers "given this state and this event, what is the next state?". useOrderIntent.ts
// does the work (write the intent to disk, POST /orders) and feeds every answer back in as an
// event. Pure TypeScript, so Vitest checks every transition in Node.
//
//   idle ──RING_UP(items, key)──▶ creating ──CREATED(order)──▶ open ──ORDER_READ──▶ paying
//                                    │  ▲                         │  ▲                   │
//                     LOST/REJECTED  ▼  │ RETRY                    │  └──── declined ─────┤
//                                  failed ──DISCARD──▶ idle        │                      │
//                                                       TIMED_OUT  ▼            ORDER_READ ▼
//                                                               expired                  paid
//
//   idle ──RESUME(orderId)──▶ resuming ──ORDER_READ──▶ open | paying | paid | expired
//   open | paying | paid | expired | resuming ──NEW_ORDER──▶ idle
//
// The one rule that matters: an intent has ONE idempotency key. The key enters only through
// RING_UP (the screen makes it with randomUUID) and is copied forward from then on, through
// every RETRY. So a POST whose answer was lost is sent again with the same key, and the server
// answers with the order it already made (201, `Idempotent-Replayed: true`) instead of making
// a second one. The only exception is `idempotency_mismatch`: the server says this key was used
// for a DIFFERENT body, which is a bug on our side; that key is burnt, and RETRY takes the
// fresh key the screen passes with every RETRY.
//
// S4: once the order exists, the screen polls GET /orders/{id} and every answer comes in as
// ORDER_READ. Two guards decide whether it counts: the order id (a read of another order is
// ignored) and the version (a lower one is a stale read, ignored; an EQUAL one is accepted,
// because an order that expires keeps its version). Then the order's own status picks the
// state: the server, not the till, decides when an order is paying, paid or expired. The till
// adds only two things of its own: TIMED_OUT (its server-time countdown reached 0, so it does
// not wait a poll to say "expired") and the declined notice (a `paying` order that comes back
// `open` had its payment declined).
import type { Order } from '@mensa/api';
import { isStale } from '@mensa/domain';

/** One line of POST /orders: which item, how many. The body's `items`. */
export interface OrderItem {
  itemId: string;
  quantity: number;
}

export type OrderItems = readonly OrderItem[];

/** An error answer reduced to what the reducer reads (toProblem in @mensa/api gives this). */
export interface OrderProblem {
  code: string;
  status: number;
  retryable: boolean;
}

/** Why the order could not be created, as the screen explains it. */
export type OrderFailure =
  /** No answer (offline, timeout, connection dropped): the order may or may not exist. */
  | { kind: 'lost' }
  /** 400 invalid_request: the server does not sell one of the items at this till. */
  | { kind: 'notOnMenu' }
  /** 422 idempotency_mismatch: our key was already used for another body. A bug. */
  | { kind: 'keyMismatch' }
  /** Any other refusal, with its code shown to the cashier. */
  | { kind: 'problem'; code: string; status: number; retryable: boolean };

export type OrderIntentState =
  /** Nothing rung up: the menu and the basket. */
  | { kind: 'idle' }
  /** POST /orders is out (or about to be). `attempt` counts the sends of this key, from 1. */
  | { kind: 'creating'; key: string; items: OrderItems; attempt: number }
  /**
   * The order can be paid: show its QR code. `declinedOnce`: it came back from `paying`, so a
   * payment was declined; the screen says so until the state changes again.
   */
  | { kind: 'open'; order: Order; declinedOnce?: boolean }
  /** Someone's payment is being checked. The QR code is hidden: nobody else may scan it. */
  | { kind: 'paying'; order: Order }
  /** The order is paid. Kept (on screen and on disk) until "Next order". */
  | { kind: 'paid'; order: Order }
  /** Nobody paid in time: by the server's word, or by the countdown in server time. */
  | { kind: 'expired'; order: Order }
  /** After a restart: the saved order id, waiting for its first read. */
  | { kind: 'resuming'; orderId: string }
  /** The POST failed or got no answer. The key and items are kept for RETRY. */
  | { kind: 'failed'; key: string; items: OrderItems; attempt: number; reason: OrderFailure };

export type OrderEvent =
  /** "Ring up": the basket's lines and a fresh key. */
  | { type: 'RING_UP'; items: OrderItems; key: string }
  /** 201 from POST /orders (first answer or a same-key replay). */
  | { type: 'CREATED'; order: Order }
  /** No answer: network, timeout or aborted, or a 502/504 from the server. */
  | { type: 'LOST' }
  /** The server answered with an error. */
  | { type: 'REJECTED'; problem: OrderProblem }
  /** "Try again". `freshKey` is only used after a key mismatch; otherwise the key is kept. */
  | { type: 'RETRY'; freshKey: string }
  /** "Discard" after a failure: back to the basket, the intent forgotten. */
  | { type: 'DISCARD' }
  /** "New order" / "Cancel order" / "Next order" on the order screen: back to the menu. */
  | { type: 'NEW_ORDER' }
  /** A successful GET /orders/{id} (a poll, the first read after a restart). */
  | { type: 'ORDER_READ'; order: Order }
  /** The countdown of this order reached 0 by server time. */
  | { type: 'TIMED_OUT'; orderId: string }
  /** At start: the saved intent has an order id; show that order again once it is read. */
  | { type: 'RESUME'; orderId: string };

export const IDLE: OrderIntentState = { kind: 'idle' };

/**
 * The next state. An event that does not fit the current state returns the SAME object, so a
 * double tap on "Ring up" or a late answer for a flow that has moved on changes nothing (and
 * React skips the re-render).
 */
export function orderIntentReducer(state: OrderIntentState, event: OrderEvent): OrderIntentState {
  switch (event.type) {
    case 'RING_UP':
      // Only from idle (a second tap while creating is ignored), and never an empty order:
      // the spec's minItems is 1.
      if (state.kind !== 'idle' || event.items.length === 0 || event.key === '') return state;
      return { kind: 'creating', key: event.key, items: event.items, attempt: 1 };
    case 'CREATED':
      return state.kind === 'creating' ? { kind: 'open', order: event.order } : state;
    case 'LOST':
      return state.kind === 'creating' ? failed(state, { kind: 'lost' }) : state;
    case 'REJECTED':
      return state.kind === 'creating' ? failed(state, failureFor(event.problem)) : state;
    case 'RETRY':
      if (state.kind !== 'failed' || !canRetry(state.reason)) return state;
      return {
        kind: 'creating',
        // Same key, so a POST that did land is answered with its order, never a second one.
        key: state.reason.kind === 'keyMismatch' ? event.freshKey : state.key,
        items: state.items,
        attempt: state.attempt + 1,
      };
    case 'DISCARD':
      return state.kind === 'failed' ? IDLE : state;
    case 'NEW_ORDER':
      return state.kind === 'idle' || state.kind === 'creating' || state.kind === 'failed'
        ? state
        : IDLE;
    case 'ORDER_READ':
      return orderRead(state, event.order);
    case 'TIMED_OUT':
      // Only from open. A `paying` order is held by its pending payment, even past expiresAt
      // (the server keeps it `paying` until the payment is decided), so the clock says nothing
      // about it; the next read does.
      if (state.kind !== 'open' || state.order.id !== event.orderId) return state;
      return { kind: 'expired', order: state.order };
    case 'RESUME':
      return state.kind === 'idle' && event.orderId !== ''
        ? { kind: 'resuming', orderId: event.orderId }
        : state;
  }
}

/** The order this flow is showing (or about to), or null when it shows none. */
export function flowOrderId(state: OrderIntentState): string | null {
  switch (state.kind) {
    case 'open':
    case 'paying':
    case 'paid':
    case 'expired':
      return state.order.id;
    case 'resuming':
      return state.orderId;
    case 'idle':
    case 'creating':
    case 'failed':
      return null;
  }
}

/** The states that show an order. */
export type OrderShown = Extract<OrderIntentState, { order: Order }>;

/**
 * What the screen of order `orderId` shows, and whether the flow holds that order (`held`).
 * Held: the flow's state, which knows more than one read (the declined notice, TIMED_OUT, a
 * stale read dropped). Not held, or still `resuming`: the order's own status from the newest
 * read (a URL typed into the browser; the first render after a restart). Null: nothing read yet.
 */
export function orderOnScreen(
  flow: OrderIntentState,
  orderId: string,
  read: Order | undefined,
): { state: OrderShown; held: boolean } | null {
  const held = flowOrderId(flow) === orderId;
  if (held && 'order' in flow) return { state: flow, held };
  if (read === undefined || read.id !== orderId) return null;
  return { state: stateForOrder(read), held };
}

/**
 * The state an order's own status asks for, with nothing else known: used for every accepted
 * read, and by the screen when the flow is not showing this order (a URL typed into the
 * browser). The server's four statuses map one to one.
 */
export function stateForOrder(order: Order): OrderShown {
  switch (order.status) {
    case 'open':
      return { kind: 'open', order };
    case 'paying':
      return { kind: 'paying', order };
    case 'paid':
      return { kind: 'paid', order };
    case 'expired':
      return { kind: 'expired', order };
  }
}

/** ORDER_READ: the guards (which order, which version), then the order's status decides. */
function orderRead(state: OrderIntentState, order: Order): OrderIntentState {
  if (flowOrderId(state) !== order.id) return state;
  if (state.kind === 'resuming') return stateForOrder(order);
  // Only states with an order are left (flowOrderId is null for the others).
  if (!('order' in state)) return state;
  // A stale read: the server already told us more. Equal is accepted (see the header).
  if (isStale(state.order, order)) return state;
  // The very same object (the cache handed us what we have): nothing new.
  if (order === state.order) return state;
  // An expired order never becomes open again. The till's clock said expired (TIMED_OUT); a
  // read that still says open is the server not having flipped yet, not news. A paying or paid
  // read IS news (a payment came in during the last second) and is taken.
  if (state.kind === 'expired' && order.status === 'open') return state;
  const next = stateForOrder(order);
  if (next.kind !== 'open') return next;
  // Back to open after paying: the payment was declined, and the order is free again.
  // Re-reads while open keep the notice; any other state drops it.
  const declinedOnce =
    state.kind === 'paying' || (state.kind === 'open' && state.declinedOnce === true);
  return declinedOnce ? { ...next, declinedOnce } : next;
}

function failed(
  state: Extract<OrderIntentState, { kind: 'creating' }>,
  reason: OrderFailure,
): OrderIntentState {
  return { kind: 'failed', key: state.key, items: state.items, attempt: state.attempt, reason };
}

/** A refusal as the reason the screen explains. */
export function failureFor(problem: OrderProblem): OrderFailure {
  switch (problem.code) {
    case 'invalid_request':
      return { kind: 'notOnMenu' };
    case 'idempotency_mismatch':
      return { kind: 'keyMismatch' };
    default:
      return { kind: 'problem', ...problem };
  }
}

/**
 * Whether "Try again" makes sense. A lost answer: yes, with the same key (safe either way).
 * A key mismatch: yes, with a new key. An item not on the menu: no, the same basket would be
 * refused again; the cashier discards and fixes it. Anything else: when the server says so.
 */
export function canRetry(reason: OrderFailure): boolean {
  switch (reason.kind) {
    case 'lost':
    case 'keyMismatch':
      return true;
    case 'notOnMenu':
      return false;
    case 'problem':
      return reason.retryable;
  }
}

/**
 * Every failure of createOrder as exactly one event. The answer may have been lost on the way
 * back (no answer at all, or the server's own 502 `connection_dropped` / 504 `timeout`, which
 * it documents as "may have happened"): LOST. Anything else is a real answer: REJECTED.
 */
export function orderProblemToEvent(problem: OrderProblem): OrderEvent {
  if (problem.status === 0) return { type: 'LOST' };
  if (problem.code === 'connection_dropped' || problem.code === 'timeout') return { type: 'LOST' };
  return { type: 'REJECTED', problem };
}

/**
 * A string that changes exactly when the POST must be sent (again): the key and the attempt.
 * The effect in useOrderIntent restarts on this, not on the state object, so a re-render (a
 * language switch, a menu refetch) never aborts a POST in flight. Null: nothing to send.
 */
export function sendKey(state: OrderIntentState): string | null {
  return state.kind === 'creating' ? `${state.key}:${state.attempt}` : null;
}
