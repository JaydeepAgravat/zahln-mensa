// The pure decisions behind the refund detail screen, tested in Node (detail.test.ts): whether
// this payment can be refunded at all, what the typed amount means, which sentence a refusal
// gets, and how often the payment is read again.
import { pollDelayMs, type PaymentDetail, type Random } from '@mensa/api';
import {
  parseMoneyInput,
  validateRefundAmount,
  type Cents,
  type RefundFailReason,
  type RefundIntentState,
} from '@mensa/domain';

/** The API's refund window: "Refunds are possible for 30 days" (422 refund_window_closed). */
export const REFUND_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

/** Why the form is not shown. */
export type RefundBlock =
  /** The payment is pending or declined: no money arrived, so none can go back. */
  | 'notConfirmed'
  /** Completed refunds add up to the whole amount. */
  | 'fullyRefunded'
  /** Nothing left, but part of it is still being refunded (pending). */
  | 'restPending'
  /** Older than 30 days: the server says 0 can be refunded. */
  | 'windowClosed'
  /** The server says 0 for a reason this app does not know. */
  | 'nothingLeft';

/**
 * Whether this payment can take a refund, from the server's own numbers: the form appears only
 * when `refundableAmountCents` is above 0. That number is the server's word (amount minus
 * completed minus pending refunds, and 0 once the window has closed: seen live on 31 Oct for
 * payments of 30 Sep), so the till never computes it; it only explains a 0.
 * `nowMs` is server time.
 */
export function refundBlock(payment: PaymentDetail, nowMs: number): RefundBlock | null {
  if (payment.status !== 'confirmed') return 'notConfirmed';
  if (payment.refundableAmountCents > 0) return null;
  if (payment.refundedAmountCents >= payment.amountCents) return 'fullyRefunded';
  if (payment.refundedAmountCents + payment.pendingRefundAmountCents >= payment.amountCents) {
    return 'restPending';
  }
  if (nowMs - Date.parse(payment.createdAt) >= REFUND_WINDOW_MS) return 'windowClosed';
  return 'nothingLeft';
}

/** What the amount field holds right now. */
export type AmountCheck =
  | { kind: 'empty' }
  /** Not a clear amount: "abc", "3,405", "-3", "3 €". */
  | { kind: 'invalid' }
  | { kind: 'zero' }
  | { kind: 'exceeds'; amountCents: Cents }
  | { kind: 'ok'; amountCents: Cents };

// "0", "0,0", "0.00", "00": zero written out (parseMoneyInput refuses 0 as "not an amount",
// but the cashier deserves "more than zero", not "not an amount").
const ZERO = /^0+(?:[.,]0{0,2})?$/;

/**
 * Reads the typed amount with the same rules as the reducer: parseMoneyInput (comma or dot,
 * at most two decimals, integer maths, never parseFloat), then validateRefundAmount (more
 * than 0, at most `refundable`).
 */
export function checkAmount(text: string, refundable: Cents): AmountCheck {
  const compact = text.replace(/\s/g, '');
  if (compact === '') return { kind: 'empty' };
  if (ZERO.test(compact)) return { kind: 'zero' };
  const amountCents = parseMoneyInput(compact);
  if (amountCents === null) return { kind: 'invalid' };
  switch (validateRefundAmount(amountCents, refundable)) {
    case 'zero':
      return { kind: 'zero' };
    case 'exceeds':
      return { kind: 'exceeds', amountCents };
    case 'ok':
      return { kind: 'ok', amountCents };
  }
}

// One sentence per reason the reducer knows (PLAN 4.2). `satisfies` makes TypeScript check
// that every RefundFailReason has one: a reason added to the domain fails the typecheck here.
const FAIL_KEYS = {
  exceeds: 'till.refunds.failed.exceeds',
  not_refundable: 'till.refunds.failed.not_refundable',
  window_closed: 'till.refunds.failed.window_closed',
  forbidden: 'till.refunds.failed.forbidden',
  mismatch: 'till.refunds.failed.mismatch',
  refund_failed: 'till.refunds.failed.refund_failed',
  unknown: 'till.refunds.failed.unknown',
} as const satisfies Record<RefundFailReason, string>;

/** The translation key of the sentence for a failed refund. */
export function failSentenceKey(reason: RefundFailReason): (typeof FAIL_KEYS)[RefundFailReason] {
  return FAIL_KEYS[reason];
}

/**
 * True while the flow itself needs fresh reads of the payment: after a lost answer (our
 * refund may exist; the reducer spots it in `refunds`) and while our refund is pending.
 */
export function flowNeedsReads(flow: RefundIntentState): boolean {
  return (flow.kind === 'requesting' && flow.outcomeUnknown) || flow.kind === 'pending';
}

/**
 * The detail query's refetchInterval: while the flow needs reads, while any refund of the
 * payment is pending (one this screen did not send: a colleague's on this till, or ours from
 * before a restart), or while an earlier refund is being checked after a restart. The pause is the pay flow's: about 1 s, 2 s, 4 s, then 5 s, with
 * jitter (pollDelayMs). Otherwise false: a confirmed payment with nothing pending changes only
 * when someone refunds it, and this screen is where that happens.
 * `pollsSoFar`: reads (answers + failures) since the polling began.
 */
export function refundPollMs(
  flow: RefundIntentState,
  payment: PaymentDetail | undefined,
  checkingEarlier: boolean,
  pollsSoFar: number,
  random: Random = Math.random,
): number | false {
  const settling = payment?.refunds.some((refund) => refund.status === 'pending') ?? false;
  if (!flowNeedsReads(flow) && !settling && !checkingEarlier) return false;
  return pollDelayMs(Math.max(0, pollsSoFar) + 1, random);
}

/**
 * How far a refund's createdAt may lie BEFORE the saved intent's and still be ours. The intent
 * is written in server time (serverClock) a moment before the POST, so the refund is normally
 * later; the margin covers a server clock read that was a little behind.
 */
export const EARLIER_SKEW_MS = 60_000;

/**
 * After a restart: the refund in `refunds` that an earlier POST of this intent made, or
 * undefined. Ours: the same amount, made after the intent was written (with the skew above).
 * The first such refund wins (the API lists refunds oldest first).
 */
export function findEarlierRefund<R extends { amountCents: number; createdAt: string }>(
  saved: { amountCents: number; createdAt: string },
  refunds: readonly R[],
): R | undefined {
  const since = Date.parse(saved.createdAt) - EARLIER_SKEW_MS;
  return refunds.find(
    (refund) => refund.amountCents === saved.amountCents && Date.parse(refund.createdAt) >= since,
  );
}

/**
 * An amount as the cashier would type it, for "Full amount": "6,00" in German, "6.00" in
 * English (no € and no thousands separator, so checkAmount reads it back exactly).
 */
export function amountInputText(amount: Cents, language: 'de' | 'en'): string {
  const euros = Math.floor(amount / 100);
  const rest = String(amount % 100).padStart(2, '0');
  return `${euros}${language === 'de' ? ',' : '.'}${rest}`;
}
