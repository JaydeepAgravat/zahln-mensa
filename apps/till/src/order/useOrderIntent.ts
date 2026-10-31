// The order intent in React: the app's one flow store, the hook that reads it, the commands
// the screens call, and the effect hook that does the work the reducer asks for.
//
// The reducer (intent.ts) never fetches, stores or creates keys. This file is where that
// happens, and every answer goes back in as an event:
// - "Ring up" and "Try again" make the keys (randomUUID from expo-crypto);
// - while `creating`: write the intent to MMKV, THEN POST /orders with its key;
// - the 201: add the order id on disk, put the order in the TanStack cache, CREATED, open the
//   QR screen, empty the basket;
// - a failure: exactly one event (LOST or REJECTED), and the reducer decides what it means.
import { createOrder, orderQuery, toProblem } from '@mensa/api';
import { useQueryClient } from '@tanstack/react-query';
import { randomUUID } from 'expo-crypto';
import { useRouter } from 'expo-router';
import { useEffect, useEffectEvent, useSyncExternalStore } from 'react';
import { api, serverClock } from '@/api';
import { orderIntentStore } from '@/storage/appStorage';
import { createOrderFlow } from './flow';
import { orderProblemToEvent, sendKey, type OrderIntentState, type OrderItems } from './intent';

/** The till's one order flow, created when the app starts. */
export const orderFlow = createOrderFlow();

/** The flow's state; re-renders the component when it changes. */
export function useOrderFlow(): OrderIntentState {
  return useSyncExternalStore(orderFlow.subscribe, orderFlow.getState);
}

/** "Ring up": these lines with a fresh key. Ignored by the reducer unless the till is idle. */
export function ringUp(items: OrderItems): void {
  orderFlow.dispatch({ type: 'RING_UP', items, key: randomUUID() });
}

/**
 * "Try again". A fresh key goes with every RETRY, but the reducer only uses it after a key
 * mismatch; for a lost answer it keeps the old key, which is the whole point.
 */
export function retryOrder(): void {
  orderFlow.dispatch({ type: 'RETRY', freshKey: randomUUID() });
}

/** "Discard" after a failure: back to the basket, and the intent leaves the disk. */
export function discardOrder(): void {
  if (orderFlow.getState().kind !== 'failed') return;
  orderFlow.dispatch({ type: 'DISCARD' });
  orderIntentStore().clear();
}

/**
 * Forgets the intent of this order on the disk (when it expired, or the cashier ends it). Only
 * if the saved intent IS this order: an old QR screen must never wipe a newer order's key.
 */
export function forgetOrder(orderId: string): void {
  const store = orderIntentStore();
  if (store.read()?.orderId === orderId) store.clear();
}

/**
 * "New order" or "Cancel order" on the QR screen: the flow back to idle and the intent off the
 * disk. Local only: the server has no endpoint to cancel an order. The order stays `open` on
 * the server until it expires by itself (5 minutes), and nobody can pay it from this till
 * any more because its QR code is gone.
 */
export function endOrder(orderId: string): void {
  orderFlow.dispatch({ type: 'NEW_ORDER' });
  forgetOrder(orderId);
}

/**
 * The effects for the flow. Mounted by the menu screen, which stays mounted under the QR
 * screen for as long as the cashier is signed in. `owner` is the signed-in username (stored
 * with the intent); `onCreated` runs once the order exists (the menu empties its basket).
 */
export function useOrderIntent(owner: string, onCreated: () => void): OrderIntentState {
  const state = useOrderFlow();
  const queryClient = useQueryClient();
  const router = useRouter();

  // One POST of the current intent. useEffectEvent: it reads the newest owner, router and
  // callback when it runs, without being a reason for the effect below to restart.
  const send = useEffectEvent(async (signal: AbortSignal) => {
    const current = orderFlow.getState();
    if (current.kind !== 'creating') return;
    const { key, items } = current;
    const store = orderIntentStore();
    // createdAt of the FIRST write of this key, kept through retries and a restart: it says
    // how old the intent is (resume.ts drops an unsent one older than an order's lifetime).
    const before = store.read();
    const createdAt =
      before?.key === key ? before.createdAt : new Date(serverClock.now()).toISOString();
    // On disk BEFORE the request leaves. MMKV writes synchronously, so when this line returns
    // the key is stored; if the tablet dies during the POST, the next start finds it.
    store.write({ owner, key, items, createdAt });
    const result = await createOrder(api, {
      idempotencyKey: key,
      body: { items: items.map(({ itemId, quantity }) => ({ itemId, quantity })) },
      signal,
    });
    // Aborted: the screen went away (sign-out). The intent is on disk; nothing to dispatch.
    if (signal.aborted) return;
    if (!result.ok) {
      orderFlow.dispatch(orderProblemToEvent(toProblem(result.failure)));
      return;
    }
    const order = result.data;
    // The order id next to the key: a restart from now on reopens this order's QR screen.
    store.write({ owner, key, items, createdAt, orderId: order.id });
    // The 201 body IS the order: put it in the cache under GET /orders/{id}'s key, so the QR
    // screen draws at once without a second request, and S4's poll reads the same entry.
    queryClient.setQueryData(orderQuery(api, order.id).queryKey, order);
    orderFlow.dispatch({ type: 'CREATED', order });
    onCreated();
    router.push(`/order/${order.id}`);
  });

  // One effect per POST, restarted only when the key or the attempt changes (sendKey). Keyed
  // on the state object instead, any re-render that made a new state (or the menu refetching)
  // would run the cleanup: abort the POST in flight and send it again, a lost answer we caused
  // ourselves. The cleanup aborts the request when the screen goes away.
  const work = sendKey(state);
  useEffect(() => {
    if (work === null) return;
    const controller = new AbortController();
    void send(controller.signal);
    return () => controller.abort();
  }, [work]);

  return state;
}
