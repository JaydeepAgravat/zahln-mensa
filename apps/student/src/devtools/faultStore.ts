// The dev faults while the app runs: the switches the faults screen edits, and which requests
// they touch. Pure (no React Native), so Vitest checks it; useFaults.ts connects it to React.
//
// The fault middleware keeps a reference to ONE FaultSettings object for the app's whole life
// and reads it on every request. So this store never replaces that object: `set` and `reset`
// change its fields in place, then tell the subscribers (the faults screen) to read again.
// A 'once' fault that fires switches itself off inside the same object without telling anyone;
// `read` sees it at once, and useFaults re-reads on a timer so the screen shows it too.
import {
  createFaultSettings,
  type FaultSettings,
  type FaultSpec,
  type FaultTarget,
} from '@mensa/api/faults';

/** What the screen shows: a copy, so a screen cannot change the middleware's object by accident. */
export interface FaultState {
  settings: FaultSettings;
  target: FaultTarget;
}

/** One change from the screen: any of the switches, the target, or both. */
export type FaultChange = Partial<FaultSettings> & { target?: FaultTarget };

export interface FaultStore {
  /** The live object for the middleware. The same object until the app is closed. */
  readonly settings: FaultSettings;
  /** A copy of the switches and the target, as they are right now. */
  read(): FaultState;
  /** Changes some switches (in place) or the target, then tells the subscribers. */
  set(change: FaultChange): void;
  /** Every fault off, the default target again, then tells the subscribers. */
  reset(): void;
  /** Calls `listener` after every set or reset; returns the function that stops it. */
  subscribe(listener: () => void): () => void;
}

/** A store that starts from `initial` (EXPO_PUBLIC_FAULTS, read once at start). */
export function createFaultStore(
  initial: Pick<FaultSpec, 'settings' | 'target'>,
  defaultTarget: FaultTarget = 'pay',
): FaultStore {
  // A copy: the caller's object stays theirs.
  const settings: FaultSettings = { ...initial.settings };
  let target = initial.target;
  const listeners = new Set<() => void>();

  function notify() {
    for (const listener of listeners) listener();
  }

  return {
    settings,
    read: () => ({ settings: { ...settings }, target }),
    set(change) {
      const { target: newTarget, ...switches } = change;
      // Object.assign writes into `settings` itself; the middleware sees the change on the
      // next request because it holds this very object.
      Object.assign(settings, switches);
      if (newTarget !== undefined) target = newTarget;
      notify();
    },
    reset() {
      Object.assign(settings, createFaultSettings());
      target = defaultTarget;
      notify();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
