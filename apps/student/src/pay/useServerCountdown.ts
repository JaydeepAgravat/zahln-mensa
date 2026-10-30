// Seconds left until `expiresAt`, by SERVER time, updated once a second.
//
// Server time, not the phone's: the server decides when the order expires, and phone clocks
// are often wrong by minutes. serverClock learns the offset from every answer's Date header.
import { secondsUntil } from '@mensa/domain';
import { useEffect, useState } from 'react';
import { serverClock } from '@/api';

/** Seconds left until `expiresAt` (an ISO instant), never below 0. */
export function useServerCountdown(expiresAt: string): number {
  // Lazy initial value: computed on the first render, so the first frame already shows the
  // right time instead of a blank that fills in a second later.
  const [seconds, setSeconds] = useState(() => secondsUntil(expiresAt, serverClock));

  useEffect(() => {
    // Re-read the clock every second rather than counting down by 1: a timer can fire late
    // (a busy phone, the app in the background), and reading the clock never drifts.
    const id = setInterval(() => setSeconds(secondsUntil(expiresAt, serverClock)), 1000);
    // Stop the timer when the screen goes away (or expiresAt changes); otherwise it would keep
    // running, and setting state, for a screen that no longer exists.
    return () => clearInterval(id);
  }, [expiresAt]);

  // The server sets an order's expiresAt once and never moves it, so the starting value above
  // stays right. If it ever did change, the next tick (at most 1 s later) corrects the number.
  return seconds;
}
