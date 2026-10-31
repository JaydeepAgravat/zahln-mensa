// The dashboard's one API client, one session store and one server clock, created at start.
// Pages import `api` for calls and `sessionStore` / useSession() for who is signed in.
import { createSessionApi, memoryCredentials } from '@mensa/api';
import { createServerClock } from '@mensa/domain';
import { config } from '../config';
import { queryClient } from '../query/queryClient';

/** Learns the server's time from the Date header of every answer (S7: "today" in Berlin). */
export const serverClock = createServerClock();

export const { api, sessionStore } = createSessionApi(
  {
    baseUrl: config.apiBaseUrl,
    candidateId: config.candidateId,
    appVersion: config.appVersion,
    clock: serverClock,
    // A wrapper, not `fetch` itself: the client calls it as `config.fetch(request)`, and the
    // browser's fetch throws "Illegal invocation" when it is called on an object other than
    // window. The arrow function calls it plainly.
    fetch: (request) => fetch(request),
  },
  {
    // The session lives in memory only, on purpose (decided 29 Oct): no username is stored and
    // there is no passwordForRestore, so a reload shows the login form again. A finance tool
    // runs on shared office PCs; it must not stay signed in across reloads (or for the next
    // person at the desk) with nothing on the server to end that session. The password is kept
    // in memory only for the silent re-login when the ~5-minute token expires. In production
    // the server would set an HttpOnly session cookie instead, which page scripts cannot read
    // and the server can revoke.
    credentials: memoryCredentials(),
    // After a sign-out nothing the last user saw may stay in the cache for the next one.
    onSignOut: () => queryClient.clear(),
  },
);
