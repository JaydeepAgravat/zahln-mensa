// Who is signed in, for the whole app: a tiny "external store" (state outside React that React
// reads through useSyncExternalStore, see useSession.ts). No Redux or zustand: one value, four
// actions and a listener list are all this needs.
//
// What lives where:
// - the access token: only in memory (this file). It is never written to disk, so a stolen
//   backup or a rooted phone's files hold no working token, and it expires after ~5 min anyway.
// - the username: in the CredentialStore (SecureStore in the app), so the next start can sign
//   in again without a tap (restore).
// - the password: TEST_PASSWORD below.
//
// This file imports no React Native: the API client and the CredentialStore are passed in, so
// Vitest runs it in plain Node (store.test.ts).
import { login, type Api, type ApiFailure, type Session } from '@mensa/api';
import type { CredentialStore } from './credentials';

/**
 * The password of ZAHLN's seeded test users (student, staff, guest, cashier, finance).
 * In one place on purpose: this is ZAHLN's test environment, where every seeded user has this
 * password. A production app would ask the user for the password once, or better keep a
 * device-bound refresh token in SecureStore, and never embed a password in the app.
 * ADR-004 records this decision.
 */
export const TEST_PASSWORD = 'test1234';

/** The seeded payer accounts the start screen offers. */
export const SEEDED_USERS = ['student', 'staff', 'guest'] as const;
export type SeededUser = (typeof SEEDED_USERS)[number];

/** The store's one value. `restoring` only at start, until restore() has decided. */
export type SessionState =
  | { status: 'restoring' }
  | { status: 'signedOut' }
  | { status: 'signedIn'; username: string; session: Session };

/** What signIn() answers; the failure lets the screen say why. */
export type SignInResult = { ok: true } | { ok: false; failure: ApiFailure };

// Function properties, not methods: none of them uses `this`, so a screen may pass
// `sessionStore.subscribe` on its own (useSyncExternalStore does) without binding it.
export interface SessionStore {
  /** The current state. Same object until something changes (useSyncExternalStore needs that). */
  getState: () => SessionState;
  /** Calls `listener` after every change; returns the function that stops it. */
  subscribe: (listener: () => void) => () => void;
  /** The access token for the API client's Authorization header, or null when signed out. */
  getToken: () => string | null;
  /** Logs in as a seeded user; on success remembers the username. */
  signIn: (username: string) => Promise<SignInResult>;
  /** Forgets the token and the username. */
  signOut: () => Promise<void>;
  /** At app start: logs in again as the remembered user, if there is one. Runs once. */
  restore: () => Promise<void>;
  /**
   * The token expired (401 session_expired): logs in again as the signed-in user.
   * True when a new token is in place, so the API client can replay the request.
   */
  reLogin: () => Promise<boolean>;
}

/**
 * True when the server says our login itself is no good (wrong password, unknown or blocked
 * user, a token it does not accept). Logging in again would not help: forget the user.
 * session_expired is NOT in this list: that one a new login fixes.
 */
export function isAuthRejected(failure: ApiFailure): boolean {
  return (
    failure.kind === 'http' &&
    failure.problem.status === 401 &&
    (failure.problem.code === 'invalid_credentials' || failure.problem.code === 'unauthorized')
  );
}

export interface SessionStoreDeps {
  /** A client for POST /sessions. It must not send a token or re-login itself (createAppApi). */
  loginApi: Api;
  credentials: CredentialStore;
  /**
   * Runs on every sign-out, after the state has changed: the app forgets what it saved on the
   * phone for this user (the cached history). Injected, so this file stays free of storage.
   */
  onSignOut?: () => void;
}

export function createSessionStore({
  loginApi,
  credentials,
  onSignOut,
}: SessionStoreDeps): SessionStore {
  let state: SessionState = { status: 'restoring' };
  const listeners = new Set<() => void>();
  // restore() may be called twice (e.g. an effect that runs twice); the second call gets the
  // first one's promise instead of a second login.
  let restoring: Promise<void> | null = null;

  function setState(next: SessionState): void {
    state = next;
    for (const listener of listeners) listener();
  }

  function logIn(username: string) {
    return login(loginApi, { username, password: TEST_PASSWORD });
  }

  async function signIn(username: string): Promise<SignInResult> {
    const result = await logIn(username);
    if (!result.ok) return { ok: false, failure: result.failure };
    // If the Keychain/Keystore write fails, the session still works for this run; only the
    // silent sign-in after a restart is lost. Not worth failing the sign-in for.
    await credentials.setUsername(username).catch(() => undefined);
    setState({ status: 'signedIn', username, session: result.data });
    return { ok: true };
  }

  async function signOut(): Promise<void> {
    // Memory first, so the screen changes at once even if the storage call is slow.
    setState({ status: 'signedOut' });
    onSignOut?.();
    await credentials.clear().catch(() => undefined);
  }

  async function runRestore(): Promise<void> {
    // An unreadable store counts as "nobody remembered".
    const username = await credentials.getUsername().catch(() => null);
    if (username === null) {
      setState({ status: 'signedOut' });
      return;
    }
    const result = await logIn(username);
    if (result.ok) {
      setState({ status: 'signedIn', username, session: result.data });
      return;
    }
    // Show the start screen either way. Forget the user only when the server rejected it;
    // after "no connection" the next start tries again.
    if (isAuthRejected(result.failure)) await credentials.clear().catch(() => undefined);
    setState({ status: 'signedOut' });
  }

  async function reLogin(): Promise<boolean> {
    // Only renews an existing session; never signs anyone in from the background.
    if (state.status !== 'signedIn') return false;
    const { username } = state;
    const result = await logIn(username);
    if (!result.ok) {
      if (isAuthRejected(result.failure)) await signOut();
      return false;
    }
    // The user may have signed out (or switched) while the login was running: do not undo that.
    if (state.status !== 'signedIn' || state.username !== username) return false;
    setState({ status: 'signedIn', username, session: result.data });
    return true;
  }

  return {
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getToken: () => (state.status === 'signedIn' ? state.session.accessToken : null),
    signIn,
    signOut,
    restore: () => (restoring ??= runRestore()),
    reLogin,
  };
}
