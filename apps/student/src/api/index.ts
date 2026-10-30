// The app's one API client, one session store and one server clock, created at start.
// Screens import `api` for calls, `sessionStore` / useSession() for who is signed in, and
// `serverClock` for countdowns (an order's expiresAt is judged by server time, not the phone's).
import { createServerClock } from '@mensa/domain';
import { config } from '@/config';
import { secureStoreCredentials } from '@/session/secureStoreCredentials';
import { createAppApi } from './createAppApi';

/** Learns the server's time from the Date header of every answer. */
export const serverClock = createServerClock();

export const { api, sessionStore } = createAppApi(
  {
    baseUrl: config.apiBaseUrl,
    candidateId: config.candidateId,
    appVersion: config.appVersion,
    clock: serverClock,
  },
  secureStoreCredentials,
);
