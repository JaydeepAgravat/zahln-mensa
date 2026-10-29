// Server time, learned from the HTTP `Date` header that comes with every API response.
//
// Why not trust the phone's clock: people set their clocks wrong (by minutes, or by an
// hour after a daylight-saving change or a manual time-zone pick). Orders expire at the
// server's `expiresAt`, and the server is the judge. With a wrong phone clock a countdown
// would show "expired" too early (the student cannot pay a valid order) or too late
// (the student taps Pay and gets `order_expired`).
//
// How: on every response we store offset = server time − device time. Server time "now"
// is then device time + offset. We re-learn the offset on every response, so a change
// to the phone clock is corrected by the next response.
//
// The `Date` header only has whole seconds. That is fine: an order lives 5 minutes and
// the countdown shows seconds; the server still decides at the last moment.
//
// The time source is injected (`now`, default Date.now). Date.now jumps when the user
// changes the clock; until the next response the offset is then wrong by that jump. Any
// steadily increasing millisecond counter works here too: if the app passes
// `() => performance.now()` (monotonic, not affected by clock changes), the offset
// simply absorbs the different starting point. This package stays free of platform
// globals (its tsconfig has no DOM or React Native types), so the app chooses.

/** Server time, derived from the `Date` header of API responses. */
export interface ServerClock {
  /** Learns the offset from a `Date` header value. Missing or unreadable values are ignored. */
  observe(dateHeader: string | null | undefined): void;
  /** Server time now, in milliseconds since 1970 (like Date.now()). */
  now(): number;
  /** False until the first readable `Date` header; the UI can show "syncing" meanwhile. */
  isSynced(): boolean;
  /** Server time minus device time, in ms. Positive: the phone clock is behind. */
  offsetMs(): number;
}

/**
 * Creates a clock that tracks the server's time.
 * Before the first observe() the offset is 0, so now() equals the device clock and
 * isSynced() is false.
 */
export function createServerClock(now: () => number = Date.now): ServerClock {
  let offset = 0;
  let synced = false;

  return {
    observe(dateHeader) {
      if (dateHeader === null || dateHeader === undefined) return;
      const serverMs = parseHttpDate(dateHeader);
      if (serverMs === null) return;
      offset = serverMs - now();
      synced = true;
    },
    now: () => now() + offset,
    isSynced: () => synced,
    offsetMs: () => offset,
  };
}

/**
 * Milliseconds from server-now until an ISO instant such as an order's `expiresAt`.
 * Negative once the instant has passed (e.g. −2000 means "2 seconds ago").
 * Throws on an unreadable instant: that is a broken server response, not a time.
 */
export function msUntil(isoInstant: string, clock: Pick<ServerClock, 'now'>): number {
  const target = Date.parse(isoInstant);
  if (Number.isNaN(target)) {
    throw new Error(`Not a valid ISO instant: ${isoInstant}`);
  }
  return target - clock.now();
}

/**
 * Whole seconds left until the instant, for a countdown: rounded up, never below 0.
 * Rounded up so the screen shows "1 s" until the very end, and 0 only once it has passed.
 */
export function secondsUntil(isoInstant: string, clock: Pick<ServerClock, 'now'>): number {
  return Math.max(0, Math.ceil(msUntil(isoInstant, clock) / 1000));
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// The one format servers must send (RFC 7231 / RFC 9110 "IMF-fixdate"),
// e.g. "Thu, 29 Oct 2026 10:15:30 GMT". Always GMT, always English names.
const IMF_FIXDATE = /^[A-Z][a-z]{2}, (\d{2}) ([A-Z][a-z]{2}) (\d{4}) (\d{2}):(\d{2}):(\d{2}) GMT$/;

/**
 * Parses an HTTP `Date` header into milliseconds since 1970, or null if unreadable.
 * Parsed by hand instead of Date.parse, because Date.parse accepts different formats on
 * different JavaScript engines (Hermes on the phone, V8 in the browser and tests).
 */
export function parseHttpDate(value: string): number | null {
  const match = IMF_FIXDATE.exec(value.trim());
  if (match === null) return null;
  const [, day, monthName, year, hour, minute, second] = match;
  const month = MONTHS.indexOf(monthName ?? '');
  if (month === -1) return null;

  const d = Number(day);
  const h = Number(hour);
  const min = Number(minute);
  const s = Number(second);
  if (d < 1 || d > 31 || h > 23 || min > 59 || s > 59) return null;

  // Date.UTC rolls 31 Feb over into March; refuse such dates by checking the day survived.
  const ms = Date.UTC(Number(year), month, d, h, min, s);
  return new Date(ms).getUTCDate() === d ? ms : null;
}
