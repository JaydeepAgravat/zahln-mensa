// The faults screen's view of the fault store: re-renders when a switch changes.
//
// useSyncExternalStore is React's own way to read a store that lives outside React: React
// subscribes, and after each notice calls getSnapshot and re-renders only when the snapshot
// is different (compared with Object.is). Two details make that work here:
// - The snapshot is the spec TEXT ("on=pay,drop=once"), not the settings object. The object is
//   changed in place, so it would always be "the same" to Object.is; two equal strings are
//   equal, two different ones are not, so React re-renders exactly when something changed.
// - A 'once' fault that fires turns itself off inside the middleware, which tells nobody. So
//   while the screen is open we also ask React to look again every 500 ms; when nothing
//   changed, the text is equal and nothing re-renders.
import { formatFaultSpec } from '@mensa/api/faults';
import { useMemo, useSyncExternalStore } from 'react';
import { faultStore } from './faults';
import type { FaultState } from './faultStore';

/** How often the screen looks for a 'once' fault that has fired. */
const POLL_MS = 500;

/** Outside the component, so React gets the same function every render and subscribes once. */
function subscribe(onChange: () => void): () => void {
  const unsubscribe = faultStore.subscribe(onChange);
  const timer = setInterval(onChange, POLL_MS);
  return () => {
    unsubscribe();
    clearInterval(timer);
  };
}

function specNow(): string {
  const { settings, target } = faultStore.read();
  return formatFaultSpec(settings, target);
}

/** The current switches and target, plus the same as one line of text (the summary). */
export function useFaults(): FaultState & { spec: string } {
  const spec = useSyncExternalStore(subscribe, specNow);
  // A new copy only when the text changed, so the screen gets the same object between polls.
  return useMemo(() => ({ ...faultStore.read(), spec }), [spec]);
}
