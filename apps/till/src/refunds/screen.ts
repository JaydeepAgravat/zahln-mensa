// The refund detail screen's state: the domain's refund reducer, plus the two things a screen
// needs around it after a restart. Pure, so Vitest checks every case in Node (screen.test.ts).
//
// The refund flow itself is refundIntentReducer from @mensa/domain, used as it is: this file
// only passes events through to it, and decides how a screen STARTS. Why a wrapper at all:
// 1. The reducer starts from a payment read (OPEN needs the payment), and a resume needs the
//    saved intent too. Both arrive in one event here, DETAIL, so starting is pure and tested.
// 2. The reducer has no event that rebuilds `requesting` from a saved intent. The honest way
//    to get there is to replay what happened: OPEN(payment), AMOUNT_CHANGED(saved amount),
//    REQUEST(saved key, saved note), and LOST, because we do not know whether the POST before
//    the restart landed. That gives `requesting` with the SAVED key, attempt 2 and
//    `outcomeUnknown: true`, which is exactly the truth. The POST is then sent again with the
//    same key: if the first one landed, the server answers with that refund (201,
//    Idempotent-Replayed); if not, it makes it now, once.
// 3. REQUEST is refused by the reducer when the saved amount is more than the payment's
//    refundable amount NOW. That happens precisely when our earlier refund DID land and took
//    the rest (a full refund, the common case), or someone else refunded meanwhile. Then the
//    screen looks for our refund in the payment's `refunds` (same amount, made after the intent
//    was written) and follows it until it is completed or failed ("Checking an earlier
//    refund…"), or says it was not made. No new POST in either case.
import type { PaymentDetail } from '@mensa/api';
import {
  initialRefundIntent,
  refundIntentReducer,
  type Cents,
  type PaymentDetail as PaymentDetailRead,
  type RefundIntentEvent,
  type RefundIntentState,
} from '@mensa/domain';
import { findEarlierRefund } from './detail';
import type { SavedRefundIntent } from './intentStore';

/** A refund an earlier run of the app sent, which this screen follows until it is final. */
export interface EarlierRefund {
  saved: SavedRefundIntent;
  /** The refund found in the payment's `refunds`. */
  refundId: string;
}

/** What became of an earlier refund, said once above the payment. */
export interface EarlierNotice {
  /** The intent's key: the disk slot is cleared only if it still holds this one. */
  key: string;
  amountCents: Cents;
  outcome: 'completed' | 'failed' | 'notMade';
}

export interface RefundScreen {
  /** False until the first read of the payment: nothing to show or send yet. */
  started: boolean;
  /** The domain's refund flow. */
  flow: RefundIntentState;
  /** Set while an earlier refund is followed (case 3 above); the form waits meanwhile. */
  earlier: EarlierRefund | null;
  notice: EarlierNotice | null;
}

export type ScreenEvent =
  | RefundIntentEvent
  /**
   * A new read of the payment: the raw answer (for createdAt of each refund), the reducer's
   * shape of it, and what the disk holds right now with the signed-in cashier.
   */
  | {
      type: 'DETAIL';
      detail: PaymentDetail;
      read: PaymentDetailRead;
      saved: SavedRefundIntent | null;
      owner: string;
    };

export const initialScreen: RefundScreen = {
  started: false,
  flow: initialRefundIntent,
  earlier: null,
  notice: null,
};

/** The events that rebuild `requesting` from a saved intent (case 2 above). */
export function resumeEvents(
  saved: SavedRefundIntent,
  payment: PaymentDetailRead,
): RefundIntentEvent[] {
  return [
    { type: 'OPEN', payment },
    { type: 'AMOUNT_CHANGED', amountCents: saved.amountCents },
    { type: 'REQUEST', key: saved.key, note: saved.note },
    { type: 'LOST' },
  ];
}

/** The saved intent, if it is this cashier's and for this payment; else null. */
export function savedFor(
  saved: SavedRefundIntent | null,
  owner: string,
  paymentId: string,
): SavedRefundIntent | null {
  return saved !== null && saved.owner === owner && saved.paymentId === paymentId ? saved : null;
}

/**
 * After a start or a sign-in: the payment whose refund screen the layout opens, or null.
 * Only the owner's intent: another cashier would send the owner's key with their own token.
 * A stranger's intent stays on disk for its owner.
 */
export function resumePaymentId(saved: SavedRefundIntent | null, username: string): string | null {
  return saved !== null && saved.owner === username ? saved.paymentId : null;
}

function open(payment: PaymentDetailRead): RefundIntentState {
  return refundIntentReducer(initialRefundIntent, { type: 'OPEN', payment });
}

// The first read: open the form, or continue the saved intent (cases 2 and 3 above).
function start(event: Extract<ScreenEvent, { type: 'DETAIL' }>): RefundScreen {
  const ours = savedFor(event.saved, event.owner, event.read.id);
  if (ours === null) return { ...initialScreen, started: true, flow: open(event.read) };

  const replayed = resumeEvents(ours, event.read).reduce(refundIntentReducer, initialRefundIntent);
  if (replayed.kind === 'requesting') return { ...initialScreen, started: true, flow: replayed };

  const notice = (outcome: EarlierNotice['outcome']): EarlierNotice => ({
    key: ours.key,
    amountCents: ours.amountCents,
    outcome,
  });
  const earlier = findEarlierRefund(ours, event.detail.refunds);
  if (earlier === undefined) {
    return { ...initialScreen, started: true, flow: open(event.read), notice: notice('notMade') };
  }
  if (earlier.status === 'pending') {
    return { ...initialScreen, started: true, earlier: { saved: ours, refundId: earlier.id } };
  }
  return {
    ...initialScreen,
    started: true,
    flow: open(event.read),
    notice: notice(earlier.status),
  };
}

/**
 * The screen's reducer: (state, event) → next state. Pure. Flow events go to the domain
 * reducer unchanged; an event that changes nothing returns the same object.
 */
export function refundScreenReducer(screen: RefundScreen, event: ScreenEvent): RefundScreen {
  if (event.type !== 'DETAIL') {
    const flow = refundIntentReducer(screen.flow, event);
    if (flow === screen.flow) return screen;
    // A new refund is on its way: the notice about the earlier one has had its moment.
    return { ...screen, flow, notice: event.type === 'REQUEST' ? null : screen.notice };
  }
  if (!screen.started) return start(event);

  if (screen.earlier !== null) {
    const { saved, refundId } = screen.earlier;
    const refund = event.detail.refunds.find((r) => r.id === refundId);
    if (refund === undefined || refund.status === 'pending') return screen;
    return {
      ...screen,
      flow: open(event.read),
      earlier: null,
      notice: { key: saved.key, amountCents: saved.amountCents, outcome: refund.status },
    };
  }

  const flow = refundIntentReducer(screen.flow, { type: 'PAYMENT_READ', payment: event.read });
  return flow === screen.flow ? screen : { ...screen, flow };
}

/**
 * The key of the POST to send now, or null: the effect that sends it restarts only when this
 * changes (a new key, or the next attempt of the same key), never on a new state object. A
 * payment read while `requesting` makes a new state but must not abort the POST in flight.
 */
export function sendKey(flow: RefundIntentState): string | null {
  return flow.kind === 'requesting' ? `${flow.intent.key}#${flow.attempt}` : null;
}

/**
 * Whether the disk slot is cleared now: only when the refund it holds is settled, and only if
 * the slot still holds THAT refund (a newer intent is never wiped).
 * - completed: the slot's key is the completed intent's key;
 * - failed: the slot is this cashier's and for the failed payment (`failed` keeps no key, but
 *   the only intent that can fail on this screen is the one written before its POST);
 * - an earlier refund settled or was not made: the slot's key is the notice's.
 */
export function shouldClearSaved(
  screen: RefundScreen,
  saved: SavedRefundIntent | null,
  owner: string,
): boolean {
  if (saved === null) return false;
  const { flow, notice } = screen;
  if (flow.kind === 'completed' && saved.key === flow.intent.key) return true;
  if (flow.kind === 'failed' && saved.owner === owner && saved.paymentId === flow.paymentId) {
    return true;
  }
  return notice !== null && screen.earlier === null && saved.key === notice.key;
}
