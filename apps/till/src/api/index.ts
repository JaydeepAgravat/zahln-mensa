// The till's one API client, one session store and one server clock, created at start.
// Screens import `api` for calls and `sessionStore` / useSession() for who is signed in;
// `serverClock` is for the order countdown from S3 (an order's expiresAt is judged by server
// time, not the tablet's).
import { createSessionApi } from '@mensa/api';
import { createServerClock } from '@mensa/domain';
import { fetch as expoFetch } from 'expo/fetch';
import { config } from '@/config';
import { installDevFaults } from '@/devtools/faults';
import { mmkvCredentials } from '@/session/mmkvCredentials';
import { TEST_PASSWORD } from '@/session/seededCashiers';
import { keyValueStorage } from '@/storage/appStorage';

/** Learns the server's time from the Date header of every answer. */
export const serverClock = createServerClock();

export const { api, sessionStore } = createSessionApi(
  {
    baseUrl: config.apiBaseUrl,
    candidateId: config.candidateId,
    appVersion: config.appVersion,
    clock: serverClock,
    // Expo's own fetch (the src copy), as in the student app: Rozenite's Network Activity panel
    // records only requests through it. On the web it is the browser's fetch.
    fetch: (request) => expoFetch(request),
  },
  {
    // The username in the till's MMKV (localStorage on the web), see mmkvCredentials.ts.
    credentials: mmkvCredentials(keyValueStorage),
    // Every seeded cashier has the same password, so a restarted till signs in by itself.
    passwordForRestore: () => TEST_PASSWORD,
  },
);

// Dev builds only: the fault switch, from ?faults= on the web or EXPO_PUBLIC_FAULTS on a device
// (see src/devtools/faults.ts). Release builds and the deployed web build install nothing.
installDevFaults(api, config.apiBaseUrl);
