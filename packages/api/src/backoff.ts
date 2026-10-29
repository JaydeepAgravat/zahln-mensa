// How long to wait before trying again (PLAN 4.1).
//
// "Full jitter": the wait is a RANDOM time between 0 and a ceiling that doubles with each
// attempt. Why random: when the server hiccups, every phone in the mensa fails at the same
// moment. With a fixed delay they would all come back at the same moment too and knock the
// server over again. Random waits spread them out. Why doubling: if the server is still down
// after a short wait, waiting longer gives it room to recover.
//
// Randomness and sleeping are passed in, so tests can make them exact.

/** Returns a number in [0, 1), like Math.random. Tests pass a fixed value. */
export type Random = () => number;

/** Waits `ms`, or less if `signal` aborts first. Never rejects. */
export type Sleep = (ms: number, signal?: AbortSignal) => Promise<void>;

export interface BackoffOptions {
  /** Ceiling for attempt 1. Default 500 ms. */
  baseMs?: number;
  /** The ceiling never grows past this. Default 8000 ms. */
  capMs?: number;
  random?: Random;
}

/**
 * The wait before the retry that follows failed attempt number `attempt` (1-based).
 * attempt 1 → 0..500 ms, 2 → 0..1000, 3 → 0..2000, 4 → 0..4000, 5 and later → 0..8000.
 * The pay flow uses this too, for its own POST retries (the pay reducer counts attempts).
 */
export function backoffMs(attempt: number, options: BackoffOptions = {}): number {
  const { baseMs = 500, capMs = 8000, random = Math.random } = options;
  // 2 ** (attempt - 1): 1, 2, 4, 8 ... times the base. Math.max keeps attempt 0 or less sane.
  const ceiling = Math.min(capMs, baseMs * 2 ** Math.max(0, attempt - 1));
  return Math.floor(random() * ceiling);
}

/**
 * The wait before poll number `attempt` (1-based) while checking a pending payment:
 * about 1 s, 2 s, 4 s, then 5 s for good (PLAN 4.1 polling).
 * Jitter here is "equal jitter": half fixed, half random, so a poll never comes back
 * almost at once (a 0 ms poll would only load the server) but phones still spread out.
 */
export function pollDelayMs(attempt: number, random: Random = Math.random): number {
  const ceiling = Math.min(5000, 1000 * 2 ** Math.max(0, attempt - 1));
  return Math.floor(ceiling / 2 + random() * (ceiling / 2));
}

/**
 * The real Sleep: a timer that is cleared if the signal aborts first, so a cancelled
 * call does not keep a timer (and the call) alive. Resolves in both cases; the caller
 * checks `signal.aborted` afterwards.
 */
export const sleep: Sleep = (ms, signal) =>
  new Promise<void>((resolve) => {
    if (signal?.aborted === true) {
      resolve();
      return;
    }
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener('abort', done, { once: true });
  });
