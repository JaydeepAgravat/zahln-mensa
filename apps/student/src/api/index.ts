// The app's one API client, one session store and one server clock, created at start.
// Screens import `api` for calls, `sessionStore` / useSession() for who is signed in, and
// `serverClock` for countdowns (an order's expiresAt is judged by server time, not the phone's).
import { createSessionApi } from '@mensa/api';
import { createServerClock } from '@mensa/domain';
import { fetch as expoFetch } from 'expo/fetch';
import { config } from '@/config';
import { installDevFaults } from '@/devtools/faults';
import { TEST_PASSWORD } from '@/session/seededUsers';
import { secureStoreCredentials } from '@/session/secureStoreCredentials';
import { historyCache } from '@/storage/appStorage';

/** Learns the server's time from the Date header of every answer. */
export const serverClock = createServerClock();

export const { api, sessionStore } = createSessionApi(
  {
    baseUrl: config.apiBaseUrl,
    candidateId: config.candidateId,
    appVersion: config.appVersion,
    clock: serverClock,
    // Expo's own fetch (the src copy), not globalThis.fetch: the bundle holds two copies of
    // Expo's fetch (build/ behind the global, src/ behind expo/fetch), and Rozenite's Network
    // Activity panel instruments the src copy, so only requests through it are recorded.
    fetch: (request) => expoFetch(request),
  },
  {
    credentials: secureStoreCredentials,
    // Every seeded user has the same password, so a remembered student signs in again by itself.
    passwordForRestore: () => TEST_PASSWORD,
    // Signing out forgets this user's payments on the phone (see historyCache.ts).
    onSignOut: () => historyCache().clear(),
  },
);

// Dev builds only: the fault switch, set on the faults screen or with EXPO_PUBLIC_FAULTS
// (see src/devtools/faults.ts). Release builds install nothing.
installDevFaults(api, config.apiBaseUrl);
