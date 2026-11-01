// Performance marks for the three moments the design doc reports: cold start, scan → review,
// confirm → result. A thin, typed wrapper over react-native-performance (the User Timing API
// for React Native): a mark is a named moment, a measure the time between two marks.
//
// - The names are closed string unions, so a typo is a type error, not a measure that never
//   appears.
// - Marks run in every build (each is one timestamp in an array). Rozenite's Performance
//   Monitor panel shows them in a `dev:rozenite` session; in dev each measure is also written
//   to the Metro log as "[perf] <measure> <ms> ms". A release build never logs.
// - measure() never throws: when a start mark is missing (the pay screen opened by a deep
//   link has no scan), there is simply no measure. Which marks pair up is span.ts, tested.
import performance, { PerformanceObserver } from 'react-native-performance';
import { isWaitingFor, spanBetween, type TimedMark } from './span';

/** Our marks, each set at most once per occurrence (the callers guard it). */
export type MarkName =
  /** First JS run: the root layout's module body. */
  | 'app:js-start'
  /** The Restoring screen gave way to the first real screen (storage open, session decided). */
  | 'app:ready'
  /** A valid order code was read or typed, just before the pay screen opens. */
  | 'scan:code'
  /** The pay screen showed this order's review for the first time. */
  | 'pay:review'
  /** The confirmed payment's first POST is about to go out. */
  | 'pay:confirm'
  /** The first final screen after a confirm: paid, declined, paused, failed … */
  | 'pay:result';

/**
 * The library's native mark for "the process started" (Android: StartTimeProvider, at the
 * first content provider, minus the CPU time the process had used by then). It reaches JS as a
 * `react-native-mark` entry only after the first content appeared on screen.
 */
export const NATIVE_LAUNCH_START = 'nativeLaunchStart';

export type MeasureName = 'cold-start' | 'js-start' | 'scan-to-review' | 'confirm-to-result';

/** Marks the moment. `id` (an order id) ties the pay marks of one order together. */
export function mark(name: MarkName, id?: string): void {
  performance.mark(name, id === undefined ? {} : { detail: { id } });
}

/** Every entry a measure may start or end at: our marks and the library's native ones. */
function allMarks(): TimedMark[] {
  return [
    ...performance.getEntriesByType('mark'),
    ...performance.getEntriesByType('react-native-mark'),
  ];
}

/**
 * Records the measure `name` from `from` to the newest `to`, if the two pair up (span.ts);
 * otherwise does nothing. True when it was recorded.
 */
export function measure(
  name: MeasureName,
  from: MarkName | typeof NATIVE_LAUNCH_START,
  to: MarkName,
  id?: string,
): boolean {
  const span = spanBetween(allMarks(), from, to, id);
  if (span === null) return false;
  // Times, not mark names: the library looks a name up as its NEWEST mark, which may belong
  // to another order. `detail` says what was measured, for the Rozenite panel.
  performance.measure(name, { start: span.start, end: span.end, detail: { from, to, id } });
  if (__DEV__) {
    // The fallback cold start says so, so it is never taken for the native number.
    const note = name === 'cold-start' && from === 'app:js-start' ? ' (from JS start)' : '';
    devLog(`[perf] ${name} ${Math.round(span.end - span.start)} ms${note}`);
  }
  return true;
}

/** True when `from` was marked for `id` and its `to` is not marked yet. */
export function isWaiting(from: MarkName, to: MarkName, id?: string): boolean {
  return isWaitingFor(allMarks(), from, to, id);
}

/**
 * How long to wait for the native launch mark before cold start falls back to JS start. It
 * normally arrives right after the first content appeared, before `app:ready`; this is only
 * for a build where it never comes (no native module, a remote debugger).
 */
const NATIVE_MARK_WAIT_MS = 5000;

/**
 * At `app:ready`: `js-start` at once, and `cold-start` from the native launch start, now if
 * that mark is already here, else as soon as it arrives (or from JS start after the wait).
 */
export function measureStartup(): void {
  measure('js-start', 'app:js-start', 'app:ready');
  if (measure('cold-start', NATIVE_LAUNCH_START, 'app:ready')) return;

  const observer = new PerformanceObserver((list) => {
    if (list.getEntriesByName(NATIVE_LAUNCH_START).length === 0) return;
    stop();
    measure('cold-start', NATIVE_LAUNCH_START, 'app:ready');
  });
  const timer = setTimeout(() => {
    stop();
    measure('cold-start', 'app:js-start', 'app:ready');
  }, NATIVE_MARK_WAIT_MS);
  function stop() {
    observer.disconnect();
    clearTimeout(timer);
  }
  // Only new entries: the ones already there were checked just above.
  observer.observe({ type: 'react-native-mark', buffered: false });
}

/** Dev only: a count for the Rozenite panel and the Metro log (e.g. the history's rows). */
export function devMetric(name: 'history:rows', value: number): void {
  if (!__DEV__) return;
  performance.metric(name, value);
  devLog(`[perf] ${name} ${value}`);
}

/**
 * The one console.log in the app, for the Metro log. Not console.warn: in dev that also
 * raises a yellow box on the phone, as if something were wrong. Callers check __DEV__ first;
 * the lines carry a name and a number, never user data.
 */
function devLog(line: string): void {
  // eslint-disable-next-line no-console -- deliberate, dev only (see above)
  console.log(line);
}
