// The refund flow's "effects" hook, the till's twin of the student's usePayIntent: it owns the
// screen's state (screen.ts around the domain's refundIntentReducer) and does what the state
// asks for. The reducers never fetch, wait, store or make keys; this file does, and every
// answer goes back in as an event. The hook never decides an outcome itself.
//
// - The payment: GET /payments/{id} (TanStack), with the version guard (keepNewest), polled
//   only while something is settling (refundPollMs). Every new read → DETAIL, which starts the
//   screen (or resumes a saved intent) and is PAYMENT_READ for the flow from then on.
// - `requesting`: wait backoffMs when attempt > 1, write the intent to MMKV, THEN POST with its
//   key; the answer → CREATED, or refundProblemToEvent (LOST, RETRY_LATER, REJECTED).
// - The disk slot is cleared when the refund it holds is settled (shouldClearSaved).
// - Once our refund exists or the flow ends, the refunds list is marked stale, so it shows the
//   refunded amount when the cashier goes back.
import {
  backoffMs,
  paymentQuery,
  requestRefund,
  sleep,
  toPaymentDetail,
  toProblem,
  toRefundRead,
  type PaymentDetail,
} from '@mensa/api';
import { refundProblemToEvent, type RefundIntent } from '@mensa/domain';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { randomUUID } from 'expo-crypto';
import { useEffect, useEffectEvent, useMemo, useReducer } from 'react';
import { api, serverClock } from '@/api';
import { keepNewest } from '@/order/poll';
import { refundIntentStore } from '@/storage/appStorage';
import { refundPollMs } from './detail';
import { initialScreen, refundScreenReducer, sendKey, shouldClearSaved } from './screen';

export function useRefundIntent(paymentId: string, owner: string) {
  const queryClient = useQueryClient();
  const [screen, dispatch] = useReducer(refundScreenReducer, initialScreen);

  const query = useQuery({
    ...paymentQuery(api, paymentId),
    // The version guard of the cache: a lower version never replaces what is stored, so a
    // late read can never take a refund back off the screen.
    structuralSharing: keepNewest<PaymentDetail>,
    // Only while something can change by itself (a lost answer, our refund or another one
    // pending, an earlier refund being checked): 1 s, 2 s, 4 s, then 5 s, with jitter. The
    // count is every read of this payment (answers and failures); after a long visit the
    // pace starts at 5 s, which is still well within "completes within seconds".
    refetchInterval: (polled) =>
      refundPollMs(
        screen.flow,
        polled.state.data,
        screen.earlier !== null,
        polled.state.dataUpdateCount + polled.state.errorUpdateCount,
      ),
    // Money on the way: these reads must not stop because Android reported a false
    // "background" for an overlay (see useAppFocus in app/_layout.tsx and S4).
    refetchIntervalInBackground: true,
  });

  // The reducer's shape of the newest read, made once per read (toPaymentDetail throws on a
  // broken amount: the error screen is better than refunding against a wrong number).
  const data = query.data;
  const read = useMemo(() => (data === undefined ? undefined : toPaymentDetail(data)), [data]);
  useEffect(() => {
    if (data === undefined || read === undefined) return;
    // The disk is read on every DETAIL: only the first one (the start) uses it, and an MMKV
    // read is a synchronous lookup in memory.
    dispatch({ type: 'DETAIL', detail: data, read, saved: refundIntentStore().read(), owner });
  }, [data, read, owner]);

  // One POST of our intent. `attempt` > 1: an earlier POST got "not now" (503) or no answer;
  // wait the backoff for the attempt that failed, then send the SAME key again. A POST that did
  // land is answered with its refund (Idempotent-Replayed), never made twice.
  async function sendRefund(intent: RefundIntent, attempt: number, signal: AbortSignal) {
    if (attempt > 1) {
      await sleep(backoffMs(attempt - 1), signal);
      if (signal.aborted) return;
    }
    const store = refundIntentStore();
    // createdAt of the FIRST write of this key, kept through retries and a restart: a resume
    // looks for a refund made after it.
    const before = store.read();
    const createdAt =
      before?.key === intent.key ? before.createdAt : new Date(serverClock.now()).toISOString();
    // On disk BEFORE the request leaves. MMKV writes synchronously, so when this line returns
    // the key is stored; if the tablet dies during the POST, the next start finds it.
    store.write({
      owner,
      key: intent.key,
      paymentId: intent.paymentId,
      amountCents: intent.amountCents,
      note: intent.note,
      createdAt,
    });
    const result = await requestRefund(api, {
      paymentId: intent.paymentId,
      idempotencyKey: intent.key,
      // `reason` only when there is one: the same body on every attempt (another body under
      // the same key is 422 idempotency_mismatch).
      body:
        intent.note === null
          ? { amountCents: intent.amountCents }
          : { amountCents: intent.amountCents, reason: intent.note },
      signal,
    });
    // Aborted: the screen closed. The intent is on disk; a resume finds out what happened.
    if (signal.aborted) return;
    if (result.ok) {
      dispatch({ type: 'CREATED', refund: toRefundRead(result.data), replayed: result.replayed });
    } else {
      dispatch(refundProblemToEvent(toProblem(result.failure)));
    }
  }

  // useEffectEvent: reads the newest state when it runs, without restarting the effect below.
  const send = useEffectEvent((signal: AbortSignal) => {
    if (screen.flow.kind !== 'requesting') return;
    void sendRefund(screen.flow.intent, screen.flow.attempt, signal);
  });

  // One effect per POST, restarted only when the key or the attempt changes (sendKey). Keyed
  // on the state object instead, every payment read while `requesting` would abort the POST in
  // flight and send it again: a lost answer we caused ourselves. The cleanup aborts the
  // request (and the backoff wait) when the screen goes away.
  const work = sendKey(screen.flow);
  useEffect(() => {
    if (work === null) return;
    const controller = new AbortController();
    send(controller.signal);
    return () => controller.abort();
  }, [work]);

  // The disk follows the state: the slot is cleared once the refund it holds is settled.
  useEffect(() => {
    const store = refundIntentStore();
    if (shouldClearSaved(screen, store.read(), owner)) store.clear();
  }, [screen, owner]);

  // The list behind this screen is out of date once our refund exists (it shows "pending"),
  // and again when it is final ("1,50 € refunded"). invalidateQueries marks every payments
  // list stale and reads the one on screen again; the list never polls by itself.
  const settledKind =
    screen.flow.kind === 'pending' ||
    screen.flow.kind === 'completed' ||
    screen.flow.kind === 'failed'
      ? screen.flow.kind
      : null;
  useEffect(() => {
    if (settledKind !== null) void queryClient.invalidateQueries({ queryKey: ['payments'] });
  }, [settledKind, queryClient]);

  // A refusal is said with the payment's numbers as they are NOW (409: "Only 4,50 € can
  // still be refunded"), so read the payment again at once.
  const refetch = query.refetch;
  const failed = screen.flow.kind === 'failed';
  useEffect(() => {
    if (failed) void refetch();
  }, [failed, refetch]);

  return {
    screen,
    dispatch,
    /** The raw payment (names, times, refunds with their reasons). */
    payment: data,
    /** The reducer's shape of it (for OPEN after a refusal). */
    read,
    query,
    /** "Refund x €": the one place a key is made, a fresh random UUID per intent. */
    request: (note: string | null) => dispatch({ type: 'REQUEST', key: randomUUID(), note }),
  };
}
