// The till's order intent: from "Ring up" to an order with a QR code, as a pure reducer in the
// style of the student's pay reducer (ADR-003). It never fetches, stores or creates keys; it
// only answers "given this state and this event, what is the next state?". useOrderIntent.ts
// does the work (write the intent to disk, POST /orders) and feeds every answer back in as an
// event. Pure TypeScript, so Vitest checks every transition in Node.
//
//   idle ──RING_UP(items, key)──▶ creating ──CREATED(order)──▶ open ──NEW_ORDER──▶ idle
//                                    │  ▲
//                     LOST/REJECTED  ▼  │ RETRY (same key; a new one only after a key mismatch)
//                                  failed ──DISCARD──▶ idle
//
// The one rule that matters: an intent has ONE idempotency key. The key enters only through
// RING_UP (the screen makes it with randomUUID) and is copied forward from then on, through
// every RETRY. So a POST whose answer was lost is sent again with the same key, and the server
// answers with the order it already made (201, `Idempotent-Replayed: true`) instead of making
// a second one. The only exception is `idempotency_mismatch`: the server says this key was used
// for a DIFFERENT body, which is a bug on our side; that key is burnt, and RETRY takes the
// fresh key the screen passes with every RETRY.
//
// S4 extends this, it does not rewrite it: `open` is where the poll of GET /orders/{id} starts,
// and S4 adds the states that follow it (`paying`, `paid`, `expired`) plus an ORDER_READ event
// that moves between them by the order's version. `idle`, `creating` and `failed` stay exactly
// as they are, and so does every test below; NEW_ORDER will simply be accepted from the new
// states too.
import type { Order } from '@mensa/api';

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
  /** The server made the order: show its QR code. S4 polls it from here. */
  | { kind: 'open'; order: Order }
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
  /** "New order" / "Cancel order" on the QR screen: back to the menu. */
  | { type: 'NEW_ORDER' };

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
      return state.kind === 'open' ? IDLE : state;
  }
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
