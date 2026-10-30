// Does this phone have a screen lock (fingerprint, face, or PIN/pattern/password)?
//
// Asked through TanStack Query like a server read, because it is the same kind of thing: an
// async answer from outside React that can change while the app runs (the student sets up a
// PIN in Settings and comes back). With the default staleTime of 0 it is read again when the
// pay screen opens and when the app returns to the foreground, so the in-app confirm goes
// away by itself once a lock exists. The screen derives everything from the cached answer;
// no React state has to be set from an effect.
import * as LocalAuthentication from 'expo-local-authentication';

export const screenLockQuery = {
  queryKey: ['screenLock'] as const,
  queryFn: () => LocalAuthentication.getEnrolledLevelAsync(),
};

/** NONE: no biometric and no device PIN. The system prompt cannot appear; we confirm in-app. */
export function hasNoScreenLock(level: LocalAuthentication.SecurityLevel | undefined): boolean {
  return level === LocalAuthentication.SecurityLevel.NONE;
}
