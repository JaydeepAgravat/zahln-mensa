// The order intent's state for the whole app: the reducer's current state in a tiny external
// store, the same pattern as the session store (S2). Why not useReducer in one screen: three
// places need the same flow. The menu starts it ("Ring up"), the QR screen ends it ("New
// order"), and the root layout resumes it after a restart. A reducer inside the menu screen
// could only be reached from the menu. React reads this store with useSyncExternalStore
// (useOrderFlow in useOrderIntent.ts). Pure TypeScript, so Vitest tests it in Node.
import { IDLE, orderIntentReducer, type OrderEvent, type OrderIntentState } from './intent';

export interface OrderFlow {
  /** The current state. Same object until something changes (useSyncExternalStore needs that). */
  getState: () => OrderIntentState;
  /** Calls `listener` after every change; returns the function that stops it. */
  subscribe: (listener: () => void) => () => void;
  /** Runs the reducer. An event that changes nothing notifies nobody. */
  dispatch: (event: OrderEvent) => void;
  /** Back to idle without touching the disk: sign-out (the intent stays for its owner). */
  reset: () => void;
}

export function createOrderFlow(initial: OrderIntentState = IDLE): OrderFlow {
  let state = initial;
  const listeners = new Set<() => void>();
  const set = (next: OrderIntentState) => {
    if (next === state) return;
    state = next;
    for (const listener of listeners) listener();
  };
  return {
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispatch: (event) => set(orderIntentReducer(state, event)),
    reset: () => set(IDLE),
  };
}
