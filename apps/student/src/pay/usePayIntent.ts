// The pay flow's "effects" hook: it owns the reducer state and does what the state asks for.
//
// The reducer (payIntentReducer in @mensa/domain) is pure: it never fetches, waits, stores or
// creates keys. It only answers "given this state and this event, what is the next state?",
// and nextAction(state) says what should happen now. This hook is where those things actually
// happen, and every result goes back in as an event. The hook never decides an outcome: a
// POST's answer is turned into an event by payProblemToEvent / SUBMITTED, and the reducer
// decides what it means.
//
// What each action does here:
// - fetchOrder: the order query (TanStack), polled every 2 s while someone else is paying.
// - authenticate: the device's own confirm (fingerprint, face, or PIN); success → SUBMIT with
//   a fresh key. A phone with no screen lock gets our explicit "Confirm payment" button.
// - postPayment: write the intent to disk, THEN send the POST; the answer → an event.
// - replayAndPollOrder: the answer was lost. Send the SAME key again (after a backoff) while
//   reading the order; the server answers a known key with the payment it already made.
// - pollPayment: GET /payments/{id} with growing pauses until the reducer has a final answer.
// - leave: signed out → sign-out (the route guard shows pick-user); too old → update screen.
// - done: a buzz for the result. The disk is kept in step by a separate effect (storeUpdate).
import {
  backoffMs,
  orderQuery,
  paymentQuery,
  payOrder,
  pollDelayMs,
  sleep,
  toOrderRead,
  toPaymentRead,
  toProblem,
} from '@mensa/api';
import { nextAction, payIntentReducer, payProblemToEvent, type PayIntent } from '@mensa/domain';
import { useTranslation } from '@mensa/i18n';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { randomUUID } from 'expo-crypto';
import * as Haptics from 'expo-haptics';
import * as LocalAuthentication from 'expo-local-authentication';
import { useRouter } from 'expo-router';
import { useEffect, useEffectEvent, useMemo, useReducer, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { api, serverClock, sessionStore } from '@/api';
import { mark } from '@/perf/marks';
import { useSession } from '@/session/useSession';
import { intentStore } from '@/storage/appStorage';
import { actionKey, authOutcome, orderPollMs, resultHaptic, storeUpdate } from './effects';
import { initialStateFor } from './resume';
import { hasNoScreenLock, screenLockQuery } from './screenLock';

/** The part of a TanStack query that refetchInterval reads: how many reads have finished. */
type PolledQuery = { state: { dataUpdateCount: number; errorUpdateCount: number } };

export function usePayIntent(orderId: string) {
  const { t } = useTranslation();
  const router = useRouter();
  const session = useSession();
  // Who started this payment, fixed when the screen opens (the screen only exists while
  // signed in). Stored with the intent, so after a sign-out the intent is still marked as
  // theirs and only they resume it.
  const [owner] = useState(() => (session.status === 'signedIn' ? session.username : ''));

  // useReducer(reducer, argument, init): React calls init(argument) once for the first state.
  // Normally { kind: 'loadingOrder', orderId }; but if this user's saved intent is for this
  // order, a payment may already be out, so we continue it in `checking` (see resume.ts).
  const [state, dispatch] = useReducer(payIntentReducer, orderId, (id) =>
    initialStateFor(id, intentStore().read(), owner, serverClock.now()),
  );
  const action = nextAction(state);

  // Whether this phone has a screen lock, read when the screen opens (see screenLock.ts).
  // Without one, the review shows our own explicit "Confirm payment" button with a notice,
  // instead of a system prompt that cannot appear.
  const queryClient = useQueryClient();
  const screenLock = useQuery(screenLockQuery);
  const needsInAppConfirm = hasNoScreenLock(screenLock.data);
  // True once this screen has sent a POST. The result buzz is only for a payment the student
  // waited for, not for an order that was already expired when the screen opened.
  const sentPayment = useRef(false);

  // The raw order (mensa, till, items, price group: what the review shows). TanStack fetches
  // it when the screen mounts, and polls it while the reducer needs fresh reads (orderPollMs):
  // every 2 s while someone else is paying, and with growing pauses while a lost answer is
  // being replayed (the reducer then learns when the order expired with nothing on it).
  const query = useQuery({
    ...orderQuery(api, orderId),
    refetchInterval: (polled: PolledQuery) =>
      orderPollMs(state, polled.state.dataUpdateCount + polled.state.errorUpdateCount),
    // Not gated on TanStack's focus flag (see useAppFocus in app/_layout.tsx): Android reported
    // "background" for an overlay (the dev menu; on a phone the biometric prompt or a permission
    // dialog) and never "active" again, which froze every poll of a payment in flight. Money
    // beats battery here: these polls run until the reducer is final, foreground or not.
    refetchIntervalInBackground: true,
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

  // pollPayment: read our payment until it is confirmed or declined. The pause grows
  // 1 s → 2 s → 4 s → 5 s (pollDelayMs, with jitter), counted over answers AND failures.
  // A failed read (404 while the server catches up, no connection) changes nothing: the
  // reducer stays in checking, and the next poll comes anyway.
  // useQueries with a list of zero or one query, rather than useQuery with `enabled`: with no
  // payment to follow there is no query at all (no placeholder entry in the cache), and with
  // the final answer the list empties and the polling stops by itself.
  const pollPaymentId = action.kind === 'pollPayment' ? action.paymentId : null;
  const paymentPolls = useQueries({
    queries: (pollPaymentId === null ? [] : [pollPaymentId]).map((paymentId) => ({
      ...paymentQuery(api, paymentId),
      refetchInterval: (polled: PolledQuery) =>
        pollDelayMs(polled.state.dataUpdateCount + polled.state.errorUpdateCount + 1),
      // Same reason as the order query above: a false "background" must not stop this poll.
      refetchIntervalInBackground: true,
    })),
  });
  const payment = paymentPolls[0];
  const paymentData = payment?.data;
  const paymentRead = useMemo(
    () => (paymentData === undefined ? undefined : toPaymentRead(paymentData)),
    [paymentData],
  );
  useEffect(() => {
    // The reducer ignores a read of another payment and an older version (stale read).
    if (paymentRead) dispatch({ type: 'PAYMENT_READ', payment: paymentRead });
  }, [paymentRead]);
  // Said once per payment, not on every failed poll (a dead connection fails every few seconds).
  const pollFailures = payment?.errorUpdateCount ?? 0;
  const pollError = payment?.error ?? null;
  useEffect(() => {
    if (pollFailures === 1 && pollError !== null) {
      console.warn('Reading the payment failed; still checking.', pollError.message);
    }
  }, [pollFailures, pollError]);

  // Keep the disk in step with the reducer: write what intentToPersist() says to keep, clear
  // it on a final answer (see storeUpdate). The POST below also writes BEFORE it sends; this
  // effect adds what only comes later (the payment id) and the clear at the end.
  useEffect(() => {
    const store = intentStore();
    const update = storeUpdate(state, orderId, store.read());
    if (update.kind === 'write') store.write(update.intent, owner);
    if (update.kind === 'clear') store.clear();
  }, [state, orderId, owner]);

  // The device's own confirm. Never decides anything itself: success → SUBMIT with a new key,
  // cancel → AUTH_CANCELLED, no screen lock → show our own button. The reducer does the rest.
  async function authenticate(signal: AbortSignal): Promise<void> {
    // The cached answer when fresh, else read now. No lock: nothing to open here, the review
    // shows the in-app confirm (it reads the same cache). Any lock: the system prompt
    // (biometric first; the device PIN is offered as the fallback).
    const level = await queryClient.fetchQuery(screenLockQuery);
    if (signal.aborted || hasNoScreenLock(level)) return;
    // The flow left `authenticating` (the order expired, the screen closed) while the prompt
    // was open: close it, so a fingerprint cannot confirm a payment nobody wants any more.
    // Android only: iOS has no API to close its prompt from the app.
    const closePrompt = () => {
      if (Platform.OS === 'android') void LocalAuthentication.cancelAuthenticate();
    };
    signal.addEventListener('abort', closePrompt, { once: true });
    const result = await LocalAuthentication.authenticateAsync({
      promptMessage: t('pay.confirm.prompt'),
      cancelLabel: t('common.cancel'),
      // false: after failed or unavailable biometrics, the system offers the device PIN.
      disableDeviceFallback: false,
    });
    signal.removeEventListener('abort', closePrompt);
    if (signal.aborted) return;
    const outcome = authOutcome(result);
    if (outcome === 'confirmed') submit();
    // The system says there is no lock after all (removed a moment ago): remember that, and
    // the review shows the in-app confirm.
    else if (outcome === 'noScreenLock') {
      queryClient.setQueryData(screenLockQuery.queryKey, LocalAuthentication.SecurityLevel.NONE);
    } else dispatch({ type: 'AUTH_CANCELLED' });
  }

  // The one place a key is created: a fresh random UUID for a new intent. The reducer turns
  // it into the intent (key + order + amount) and from then on only ever copies that intent.
  function submit(): void {
    dispatch({ type: 'SUBMIT', key: randomUUID() });
  }

  // One POST of our intent. `attempt` > 1 means an earlier POST got "not now" (503
  // unavailable) or no answer: wait the backoff for the attempt that failed, then send the
  // same key again. Same key, so a POST that did land is answered with its payment
  // (Idempotent-Replayed), never charged twice.
  async function sendPayment(intent: PayIntent, attempt: number, signal: AbortSignal) {
    if (attempt > 1) {
      await sleep(backoffMs(attempt - 1), signal);
      if (signal.aborted) return;
    }
    // On disk BEFORE the request leaves. MMKV writes synchronously, so when this line
    // returns the key is stored; if the app dies during the POST, the next start finds it.
    intentStore().write(intent, owner);
    sentPayment.current = true;
    const result = await payOrder(api, {
      orderId: intent.orderId,
      idempotencyKey: intent.key,
      // CreatePayment has one field: the amount the student was shown. The server refuses
      // with amount_mismatch if it differs from the order's price for this account.
      body: { amountCents: intent.amountCents },
      signal,
    });
    // Aborted: the screen closed or the flow moved on. The answer is dropped; the intent is
    // on disk, so a resume (or History) finds out what happened.
    if (signal.aborted) return;
    if (result.ok) {
      dispatch({
        type: 'SUBMITTED',
        payment: toPaymentRead(result.data),
        replayed: result.replayed,
        nowMs: serverClock.now(),
      });
    } else {
      // Every failure becomes exactly one event; the reducer decides what it means
      // (a lost answer is LOST → checking, never "failed").
      dispatch(payProblemToEvent(toProblem(result.failure), serverClock.now()));
    }
  }

  // The work for the current action. useEffectEvent: reads the newest state and props when it
  // runs, without being a reason for the effect below to restart.
  const perform = useEffectEvent((signal: AbortSignal) => {
    switch (action.kind) {
      case 'authenticate':
        void authenticate(signal);
        return;
      // The same function for both: a replay IS a POST with the same key. The order polling
      // that goes with the replay is the order query above.
      case 'postPayment':
      case 'replayAndPollOrder':
        // Perf: the student confirmed and the reducer accepted it (SUBMIT took authenticating
        // to submitting, which asks for postPayment, attempt 1); the POST goes out next. Not
        // in submit(): the reducer may refuse a SUBMIT. A retry (attempt > 1) or a resumed
        // replay (replayAndPollOrder, which also starts at attempt 1) is not a new confirm.
        if (action.kind === 'postPayment' && action.attempt === 1) {
          mark('pay:confirm', action.intent.orderId);
        }
        void sendPayment(action.intent, action.attempt, signal);
        return;
      case 'leave':
        // Signed out for good: the route guard swaps this screen for pick-user. The intent
        // stays on disk (blocked keeps it) and is resumed after the next sign-in.
        if (action.to === 'sign_in') void sessionStore.signOut();
        else router.replace('/update-required');
        return;
      case 'done': {
        const haptic = sentPayment.current ? resultHaptic(state) : null;
        if (haptic !== null) {
          void Haptics.notificationAsync(
            haptic === 'success'
              ? Haptics.NotificationFeedbackType.Success
              : Haptics.NotificationFeedbackType.Error,
          );
        }
        return;
      }
      // Done by the queries above, or nothing to do (waiting for the student).
      case 'fetchOrder':
      case 'pollPayment':
      case 'waitForUser':
        return;
    }
  });

  // One effect per action, restarted only when the action really changes (actionKey). Its
  // cleanup aborts what it started: the backoff wait, the POST, the prompt. Anything that
  // arrives after that is dropped (each step checks signal.aborted), so a late answer can
  // never be dispatched into a flow that has moved on.
  const currentAction = actionKey(action);
  useEffect(() => {
    const controller = new AbortController();
    perform(controller.signal);
    return () => controller.abort();
  }, [currentAction]);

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
    /** The phone has no screen lock: show the explicit in-app confirm. */
    needsInAppConfirm,
    /** The in-app confirm's "Confirm payment": the same SUBMIT the system prompt sends. */
    confirmInApp: submit,
    /** The in-app confirm's "Cancel". */
    cancelConfirm: () => dispatch({ type: 'AUTH_CANCELLED' }),
  };
}
