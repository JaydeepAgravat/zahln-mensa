// Who is signed in, for a whole app: a tiny "external store" (state outside React that React
// reads through useSyncExternalStore, see each app's useSession.ts). No Redux or zustand: one
// value, four actions and a listener list are all this needs.
//
// Shared by the student app, the till and (from S6) the finance dashboard, so it knows no app:
// the API client, where the username is kept, and how a remembered user gets a password back
// are all passed in.
//
// What lives where:
// - the access token: only in memory (this file). It is never written to disk, so a stolen
//   backup or a rooted phone's files hold no working token, and it expires after ~5 min anyway.
// - the username: in the CredentialStore the app passes (SecureStore in the student app, MMKV
//   in the till), so the next start can sign in again without a tap (restore).
// - the password: only in memory, next to the token, for as long as the user is signed in, so
//   an expired token can be renewed (reLogin). It is never handed to the CredentialStore.
//   After a restart only `passwordForRestore` can give it back (the seeded test password in the
//   two Expo apps; nothing in the dashboard, which then shows its login form again).
//
// This file imports no React or React Native, so Vitest runs it in plain Node (store.test.ts).
import type { Api } from '../client';
import { login } from '../endpoints';
import type { ApiFailure } from '../errors';
import type { Session } from '../types';
import type { CredentialStore } from './credentials';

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
  /** Logs in; on success remembers the username (on the device) and the password (in memory). */
  signIn: (username: string, password: string) => Promise<SignInResult>;
  /** Forgets the token, the password and the username. */
  signOut: () => Promise<void>;
  /**
   * At app start: logs in again as the remembered user, if there is one and
   * `passwordForRestore` knows the password. Runs once.
   */
  restore: () => Promise<void>;
  /**
   * The token is no longer taken (401 session_expired or unauthorized): logs in again as the
   * signed-in user, with the password kept in memory. True when a new token is in place, so
   * the client can replay. False when nobody is signed in or no password is kept.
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
  /** A client for POST /sessions. It must not send a token or re-login itself (createSessionApi). */
  loginApi: Api;
  credentials: CredentialStore;
  /**
   * The password for a username remembered from an earlier run, or null when the app cannot
   * know it. Without it (or with null) restore() only decides "signed out", and the user signs
   * in again by hand. The Expo apps pass the seeded test password; the dashboard passes nothing.
   */
  passwordForRestore?: (username: string) => string | null;
  /**
   * Runs on every sign-out, after the state has changed: the app forgets what it saved on the
   * device for this user (e.g. the student's cached history). Injected, so this file stays
   * free of storage.
   */
  onSignOut?: () => void;
}

export function createSessionStore({
  loginApi,
  credentials,
  passwordForRestore,
  onSignOut,
}: SessionStoreDeps): SessionStore {
  let state: SessionState = { status: 'restoring' };
  // The signed-in user's password, for reLogin. A closure variable, not part of `state`: the
  // state is handed to every screen (and shows up in dev tools); the password must not be.
  let password: string | null = null;
  const listeners = new Set<() => void>();
  // restore() may be called twice (e.g. an effect that runs twice); the second call gets the
  // first one's promise instead of a second login.
  let restoring: Promise<void> | null = null;

  function setState(next: SessionState): void {
    state = next;
    for (const listener of listeners) listener();
  }

  function signedIn(username: string, secret: string, session: Session): void {
    password = secret;
    setState({ status: 'signedIn', username, session });
  }

  async function signIn(username: string, secret: string): Promise<SignInResult> {
    const result = await login(loginApi, { username, password: secret });
    if (!result.ok) return { ok: false, failure: result.failure };
    // If the storage write fails, the session still works for this run; only the silent
    // sign-in after a restart is lost. Not worth failing the sign-in for.
    await credentials.setUsername(username).catch(() => undefined);
    signedIn(username, secret, result.data);
    return { ok: true };
  }

  async function signOut(): Promise<void> {
    // Memory first, so the screen changes at once even if the storage call is slow.
    password = null;
    setState({ status: 'signedOut' });
    onSignOut?.();
    await credentials.clear().catch(() => undefined);
  }

  async function runRestore(): Promise<void> {
    // An unreadable store counts as "nobody remembered".
    const username = await credentials.getUsername().catch(() => null);
    const secret = username === null ? null : (passwordForRestore?.(username) ?? null);
    // Nobody remembered, or no way to get the password back: show the sign-in screen. The
    // username stays stored (a login form could offer it), it just cannot sign in by itself.
    if (username === null || secret === null) {
      setState({ status: 'signedOut' });
      return;
    }
    const result = await login(loginApi, { username, password: secret });
    if (result.ok) {
      signedIn(username, secret, result.data);
      return;
    }
    // Show the sign-in screen either way. Forget the user only when the server rejected it;
    // after "no connection" the next start tries again.
    if (isAuthRejected(result.failure)) await credentials.clear().catch(() => undefined);
    setState({ status: 'signedOut' });
  }

  async function reLogin(): Promise<boolean> {
    // Only renews an existing session; never signs anyone in from the background.
    if (state.status !== 'signedIn' || password === null) return false;
    const { username } = state;
    const secret = password;
    const result = await login(loginApi, { username, password: secret });
    if (!result.ok) {
      if (isAuthRejected(result.failure)) await signOut();
      return false;
    }
    // The user may have signed out (or switched) while the login was running: do not undo that.
    if (state.status !== 'signedIn' || state.username !== username) return false;
    signedIn(username, secret, result.data);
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
