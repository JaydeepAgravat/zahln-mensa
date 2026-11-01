// The pay screen's two marks, set from what the screen shows (`pay:confirm`, the third, is set
// in usePayIntent right before the POST; see there).
import { useEffect, useRef } from 'react';
import type { PayScreen } from '@/pay/screenState';
import { isWaiting, mark, measure } from './marks';

/**
 * The screens that end a confirmed payment: an answer (paid, declined), a refusal (paused,
 * failed, bug, already paid by someone else) or the order running out while we checked.
 */
const RESULT_SCREENS: ReadonlySet<PayScreen['kind']> = new Set([
  'paid',
  'declined',
  'paused',
  'failed',
  'bug',
  'alreadyPaid',
  'expired',
]);

/**
 * `pay:review` the first time this order's review is on screen, `pay:result` the first result
 * screen after a confirm. Effects run after React has committed the screen, so each mark is
 * the moment the student can see it, not the moment it was computed.
 */
export function usePayMarks(orderId: string, kind: PayScreen['kind']): void {
  // Once per order: the pay flow is keyed by order id, so a new order is a new ref. Without
  // it, Cancel on the prompt (back to review) would mark the review a second time.
  const reviewMarked = useRef(false);
  useEffect(() => {
    if (kind === 'review' && !reviewMarked.current) {
      reviewMarked.current = true;
      mark('pay:review', orderId);
      measure('scan-to-review', 'scan:code', 'pay:review', orderId);
    }
    // Only after a confirm that has no result yet: once per payment, and never for an order
    // that was already paid or expired when the screen opened (nothing was confirmed).
    if (RESULT_SCREENS.has(kind) && isWaiting('pay:confirm', 'pay:result', orderId)) {
      mark('pay:result', orderId);
      measure('confirm-to-result', 'pay:confirm', 'pay:result', orderId);
    }
  }, [kind, orderId]);
}
