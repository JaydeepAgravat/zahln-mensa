// The session state for React components; re-renders the component when it changes.
//
// useSyncExternalStore is React's own hook for state that lives outside React: it calls
// subscribe() once, reads getState() on every render, and renders again when a listener fires
// and getState() returns a different object. It also guarantees every component sees the same
// value in one render (no "half the screen signed out").
import type { SessionState } from '@mensa/api';
import { useSyncExternalStore } from 'react';
import { sessionStore } from '@/api';

export function useSession(): SessionState {
  return useSyncExternalStore(sessionStore.subscribe, sessionStore.getState);
}
