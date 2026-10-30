// The app's one API client, one session store and one server clock, created at start.
// Screens import `api` for calls, `sessionStore` / useSession() for who is signed in, and
// `serverClock` for countdowns (an order's expiresAt is judged by server time, not the phone's).
import { createServerClock } from '@mensa/domain';
import { config } from '@/config';
import { installDevFaults } from '@/devtools/faults';
import { secureStoreCredentials } from '@/session/secureStoreCredentials';
import { historyCache } from '@/storage/appStorage';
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
  // Signing out forgets this user's payments on the phone (see historyCache.ts).
  () => historyCache().clear(),
);

// Dev builds only, and only when Metro was started with EXPO_PUBLIC_FAULTS (see faults.ts).
installDevFaults(api, config.apiBaseUrl);
