// Builds the app's API client and its session store, wired to each other.
//
// The two need each other: the client asks the store for the token (getToken) and asks it to
// log in again when the token expired (onSessionExpired → reLogin); the store needs a client to
// call POST /sessions. To break the loop, logins go through a SECOND, plain client:
// - it sends no token: a login never needs one;
// - it has no onSessionExpired: a login can never start a re-login, which would wait for itself.
// Both clients share the same settings, clock and fetch.
//
// Plain TypeScript, no React Native: index.ts calls it with SecureStore, the integration test
// (createAppApi.test.ts) with a fake fetch and memoryCredentials.
import { createApi, type Api, type ApiConfig } from '@mensa/api';
import type { CredentialStore } from '../session/credentials';
import { createSessionStore, isAuthRejected, type SessionStore } from '../session/store';

/** Everything createApi needs except the two session hooks, which are wired here. */
export type BaseApiConfig = Omit<ApiConfig, 'getToken' | 'onSessionExpired'>;

export function createAppApi(
  base: BaseApiConfig,
  credentials: CredentialStore,
  onSignOut?: () => void,
): { api: Api; sessionStore: SessionStore } {
  const loginApi = createApi({ ...base, getToken: () => null });
  const sessionStore = createSessionStore({
    loginApi,
    credentials,
    ...(onSignOut === undefined ? {} : { onSignOut }),
  });

  const client = createApi({
    ...base,
    getToken: () => sessionStore.getToken(),
    onSessionExpired: () => sessionStore.reLogin(),
  });

  // Every call goes through here, so no screen has to remember this rule (PLAN 4.1): when the
  // server rejects our token for good (401 unauthorized), sign out, and the route guard in
  // app/_layout.tsx shows the start screen. session_expired never arrives here as long as the
  // re-login works; if it fails, the caller gets the 401 and decides (the pay flow keeps its intent).
  const api: Api = {
    raw: client.raw,
    call: async (run, options) => {
      const result = await client.call(run, options);
      if (!result.ok && isAuthRejected(result.failure)) await sessionStore.signOut();
      return result;
    },
  };

  return { api, sessionStore };
}
