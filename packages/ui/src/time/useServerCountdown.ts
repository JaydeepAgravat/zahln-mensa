// Seconds left until `expiresAt`, by SERVER time, updated once a second. The student's review
// screen and the till's QR screen count down the same order the same way.
//
// Server time, not the device's: the server decides when the order expires, and device clocks
// are often wrong by minutes. The clock (passed in by the app) learns the offset from every
// answer's Date header.
import { secondsUntil, type ServerClock } from '@mensa/domain';
import { useEffect, useState } from 'react';

/** Seconds left until `expiresAt` (an ISO instant), never below 0. */
export function useServerCountdown(expiresAt: string, clock: Pick<ServerClock, 'now'>): number {
  // Lazy initial value: computed on the first render, so the first frame already shows the
  // right time instead of a blank that fills in a second later.
  const [seconds, setSeconds] = useState(() => secondsUntil(expiresAt, clock));

  useEffect(() => {
    // Re-read the clock every second rather than counting down by 1: a timer can fire late
    // (a busy device, the app in the background), and reading the clock never drifts.
    const id = setInterval(() => setSeconds(secondsUntil(expiresAt, clock)), 1000);
    // Stop the timer when the screen goes away (or expiresAt changes); otherwise it would keep
    // running, and setting state, for a screen that no longer exists.
    return () => clearInterval(id);
  }, [expiresAt, clock]);

  // The server sets an order's expiresAt once and never moves it, so the starting value above
  // stays right. If it ever did change, the next tick (at most 1 s later) corrects the number.
  return seconds;
}
