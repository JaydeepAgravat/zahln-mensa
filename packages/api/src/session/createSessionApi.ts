// Builds an app's API client and its session store, wired to each other. Every app calls this
// once at start (the student app and the till today, the dashboard from S6).
//
// The two need each other: the client asks the store for the token (getToken) and asks it to
// log in again when the token expired (onSessionExpired → reLogin); the store needs a client to
// call POST /sessions. To break the loop, logins go through a SECOND, plain client:
// - it sends no token: a login never needs one;
// - it has no onSessionExpired: a login can never start a re-login, which would wait for itself.
// Both clients share the same settings, clock and fetch.
//
// Plain TypeScript, no React Native: the apps call it with their own CredentialStore, the
// integration test (createSessionApi.test.ts) with a fake fetch and memoryCredentials.
import { createApi, type Api, type ApiConfig } from '../client';
import {
  createSessionStore,
  isAuthRejected,
  type SessionStore,
  type SessionStoreDeps,
} from './store';

/** Everything createApi needs except the two session hooks, which are wired here. */
export type BaseApiConfig = Omit<ApiConfig, 'getToken' | 'onSessionExpired'>;

/** What the app decides about its session: where the username lives, restore, sign-out. */
export type SessionOptions = Omit<SessionStoreDeps, 'loginApi'>;

export function createSessionApi(
  base: BaseApiConfig,
  options: SessionOptions,
): { api: Api; sessionStore: SessionStore } {
  const loginApi = createApi({ ...base, getToken: () => null });
  const sessionStore = createSessionStore({ ...options, loginApi });

  const client = createApi({
    ...base,
    getToken: () => sessionStore.getToken(),
    onSessionExpired: () => sessionStore.reLogin(),
  });

  // Every call goes through here, so no screen has to remember this rule (PLAN 4.1): when the
  // server rejects our token for good (401 unauthorized), sign out, and the app's route guard
  // shows its sign-in screen. client.call already logged in again once on a 401
  // session_expired or unauthorized (needsReLogin), so a 401 unauthorized only arrives here
  // when that did not help: the re-login could not run (nobody signed in, no password kept),
  // the server refused it, or it refused the replay with the FRESH token too. A failed
  // re-login after session_expired returns that 401, which is not a rejection: the user stays
  // signed in and the caller decides (the pay flow keeps its intent).
  // Not again when already signed out: reLogin signs out itself when the server refuses the
  // login, and a second sign-out would only run onSignOut and notify the screens twice.
  const api: Api = {
    raw: client.raw,
    call: async (run, callOptions) => {
      const result = await client.call(run, callOptions);
      if (
        !result.ok &&
        isAuthRejected(result.failure) &&
        sessionStore.getState().status !== 'signedOut'
      ) {
        await sessionStore.signOut();
      }
      return result;
    },
  };

  return { api, sessionStore };
}
