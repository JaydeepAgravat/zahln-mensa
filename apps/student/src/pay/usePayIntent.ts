// The pay flow's "effects" hook: it owns the reducer state and does what the state asks for.
//
// The reducer (payIntentReducer in @mensa/domain) is pure: it never fetches, waits or stores.
// It only answers "given this state and this event, what is the next state?", and
// nextAction(state) says what should happen now (read the order, wait for the student,
// open the biometric prompt …). This hook is where those things actually happen; every
// result goes back in as an event. F5 does the reading; F6 adds authenticate and the POST.
import { orderQuery, toOrderRead } from '@mensa/api';
import { initialPayIntent, nextAction, payIntentReducer } from '@mensa/domain';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useReducer } from 'react';
import { api } from '@/api';

/** How often the order is read again while someone else's payment holds it. */
export const ORDER_BUSY_POLL_MS = 2000;

export function usePayIntent(orderId: string) {
  // useReducer(reducer, argument, init): React calls init(argument) once for the first state,
  // here initialPayIntent(orderId) = { kind: 'loadingOrder', orderId }.
  const [state, dispatch] = useReducer(payIntentReducer, orderId, initialPayIntent);
  const action = nextAction(state);

  // The raw order (mensa, till, items, price group: what the review shows). TanStack fetches
  // it when the screen mounts. `fetchOrder` also means "keep reading": in orderBusy the
  // reducer waits for someone else's payment to settle, so we poll every 2 s until it does.
  const query = useQuery({
    ...orderQuery(api, orderId),
    refetchInterval:
      action.kind === 'fetchOrder' && state.kind === 'orderBusy' ? ORDER_BUSY_POLL_MS : false,
  });

  // The fields the reducer reads, or null when this account has no price for the order.
  // Memoised on the raw data, so a new object (and a new event) only comes with a new answer.
  // toOrderRead throws on a broken amount (e.g. 3.4 cents); that ends in the error screen,
  // which is right: paying a wrong amount is worse than not paying.
  const read = useMemo(
    () => (query.data === undefined ? undefined : toOrderRead(query.data)),
    [query.data],
  );

  // Every new answer goes to the reducer, which keeps the newest version and decides whether
  // the screen moves (open → review, paying → someone else is paying, expired, paid).
  // A null (no price for us) is never sent: the reducer has no event for it; the screen shows it.
  useEffect(() => {
    if (read) dispatch({ type: 'ORDER_READ', order: read });
  }, [read]);

  return {
    state,
    dispatch,
    /** The raw order from the server, for what the reducer does not keep (names, items). */
    order: query.data,
    read,
    error: query.error,
    /** Read the order again now (Retry, and once when the countdown reaches 0). */
    refetch: query.refetch,
    isFetching: query.isFetching,
  };
}
