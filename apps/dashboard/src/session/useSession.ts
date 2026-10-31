// The session state for React components; re-renders the component when it changes.
//
// useSyncExternalStore is React's own hook for state that lives outside React (the session
// store from @mensa/api): it subscribes once, reads getState() on every render, and renders
// again when a listener fires and getState() returns a different object. The same hook as in
// the Expo apps.
import type { SessionState } from '@mensa/api';
import { useSyncExternalStore } from 'react';
import { sessionStore } from '../api';

export function useSession(): SessionState {
  return useSyncExternalStore(sessionStore.subscribe, sessionStore.getState);
}
