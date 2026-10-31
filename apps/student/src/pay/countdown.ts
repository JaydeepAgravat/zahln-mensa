// The pay flow's view of the order's countdown: which "phase" it is in, and whether paying may
// still start. Pure (no React, no clock), so Vitest tests it in Node; useServerCountdown from
// @mensa/ui feeds it the seconds, read from server time once a second. Printing the time
// ("4:59", formatCountdown) is shared with the till and lives in @mensa/ui too.

/**
 * The biometric prompt is not started with fewer seconds left than this (PLAN 4.1): a student
 * who confirms with a fingerprint at 0:03 would send the payment after the order expired and
 * get `order_expired`. Better to say "too late" before they start.
 */
export const PAY_CUTOFF_SECONDS = 10;

/** From this many seconds left on, the screen warns "less than a minute left". */
export const LAST_MINUTE_SECONDS = 60;

/**
 * - `running`: more than a minute left.
 * - `lastMinute`: 60 s down to 10 s. Pay still works; the chip turns amber.
 * - `tooLate`: 9 s down to 1 s. Pay is disabled (see PAY_CUTOFF_SECONDS).
 * - `over`: 0. The order has expired by server time.
 */
export type CountdownPhase = 'running' | 'lastMinute' | 'tooLate' | 'over';

/** Which phase a countdown with `seconds` left is in. */
export function countdownPhase(seconds: number): CountdownPhase {
  if (seconds <= 0) return 'over';
  if (seconds < PAY_CUTOFF_SECONDS) return 'tooLate';
  if (seconds <= LAST_MINUTE_SECONDS) return 'lastMinute';
  return 'running';
}

/** True while there is still enough time to start paying. */
export function canStartPaying(phase: CountdownPhase): boolean {
  return phase === 'running' || phase === 'lastMinute';
}
