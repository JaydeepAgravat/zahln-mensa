// The wiring between the API client and the session store, end to end through a real
// createApi and a scripted fake server.
import { describe, expect, it } from 'vitest';
import { createFakeFetch, json, problem } from '../testing/fakeFetch';
import type { AppConfig, Session } from '../types';
import { createSessionApi } from './createSessionApi';
import { memoryCredentials } from './credentials';

const PASSWORD = 'pw_test';

const session = (token: string): Session => ({
  accessToken: token,
  tokenType: 'Bearer',
  expiresAt: '2026-10-30T10:05:00Z',
  user: { id: 'usr_student', displayName: 'Test Student', role: 'student', priceGroup: 'student' },
});
const appConfig: AppConfig = { minAppVersion: '1.0.0', paymentsEnabled: true };

function setup(...replies: Parameters<typeof createFakeFetch>) {
  const fake = createFakeFetch(...replies);
  const credentials = memoryCredentials();
  // How often the app's sign-out hook ran: once per real sign-out, never twice for one.
  let signOuts = 0;
  const { api, sessionStore } = createSessionApi(
    {
      baseUrl: 'https://api.test',
      candidateId: 'c_test',
      appVersion: '1.0.0',
      fetch: fake.fetch,
      sleep: () => Promise.resolve(),
    },
    {
      credentials,
      onSignOut: () => {
        signOuts += 1;
      },
    },
  );
  const getConfig = () => api.call((signal) => api.raw.GET('/config', { signal }), { safe: true });
  return { fake, credentials, sessionStore, getConfig, signOuts: () => signOuts };
}

/** What was sent, one line per request: method, path and Authorization header. */
function sent(fake: ReturnType<typeof createFakeFetch>): string[] {
  return fake.requests.map(
    (r) => `${r.method} ${new URL(r.url).pathname} ${r.headers.get('Authorization')}`,
  );
}

describe('createSessionApi', () => {
  it('sends the token of the signed-in user, and no token on the login itself', async () => {
    const { fake, sessionStore, getConfig } = setup(
      json(201, session('tok_1')),
      json(200, appConfig),
    );
    await sessionStore.signIn('student', PASSWORD);

    await getConfig();

    expect(fake.requests.map((r) => r.headers.get('Authorization'))).toEqual([
      null,
      'Bearer tok_1',
    ]);
    expect(fake.requests[0]?.headers.get('X-Candidate-Id')).toBe('c_test');
  });

  it('logs in again once on session_expired and replays with the new token', async () => {
    const { fake, sessionStore, getConfig } = setup(
      json(201, session('tok_old')), // signIn
      problem(401, 'session_expired', false), // the token ran out
      json(201, session('tok_new')), // the silent re-login
      json(200, appConfig), // the replay
    );
    await sessionStore.signIn('student', PASSWORD);

    const result = await getConfig();

    expect(result).toMatchObject({ ok: true, data: appConfig });
    const sent = fake.requests.map(
      (r) => `${r.method} ${new URL(r.url).pathname} ${r.headers.get('Authorization')}`,
    );
    expect(sent).toEqual([
      'POST /sessions null',
      'GET /config Bearer tok_old',
      'POST /sessions null',
      'GET /config Bearer tok_new',
    ]);
    // Exactly one re-login, as the signed-in user, with the password kept in memory.
    expect(await fake.requests[2]?.json()).toEqual({ username: 'student', password: PASSWORD });
    expect(sessionStore.getToken()).toBe('tok_new');
  });

  it('logs in again once on unauthorized and replays, without signing out', async () => {
    const { fake, sessionStore, getConfig, signOuts } = setup(
      json(201, session('tok_old')), // signIn
      problem(401, 'unauthorized', false), // a later request with the expired token
      json(201, session('tok_new')), // the silent re-login
      json(200, appConfig), // the replay
    );
    await sessionStore.signIn('student', PASSWORD);

    expect(await getConfig()).toMatchObject({ ok: true, data: appConfig });
    expect(sent(fake)).toEqual([
      'POST /sessions null',
      'GET /config Bearer tok_old',
      'POST /sessions null',
      'GET /config Bearer tok_new',
    ]);
    expect(sessionStore.getState()).toMatchObject({ status: 'signedIn', username: 'student' });
    expect(signOuts()).toBe(0);
  });

  it('signs out when the server refuses the replay with the fresh token too', async () => {
    const { fake, credentials, sessionStore, getConfig, signOuts } = setup(
      json(201, session('tok_1')),
      problem(401, 'unauthorized', false),
      json(201, session('tok_2')), // the re-login works...
      problem(401, 'unauthorized', false), // ...but the new token is refused as well: real
    );
    await sessionStore.signIn('student', PASSWORD);

    const result = await getConfig();

    expect(result).toMatchObject({ ok: false, failure: { problem: { code: 'unauthorized' } } });
    // One re-login only, then the refusal is believed.
    expect(fake.requests).toHaveLength(4);
    expect(sessionStore.getState()).toEqual({ status: 'signedOut' });
    expect(await credentials.getUsername()).toBeNull();
    expect(signOuts()).toBe(1);
  });

  it('signs out once when the re-login itself is refused (invalid_credentials)', async () => {
    const { fake, sessionStore, getConfig, signOuts } = setup(
      json(201, session('tok_1')),
      problem(401, 'unauthorized', false),
      problem(401, 'invalid_credentials', false), // the password no longer works
    );
    await sessionStore.signIn('student', PASSWORD);

    const result = await getConfig();

    expect(result).toMatchObject({ ok: false, failure: { problem: { code: 'unauthorized' } } });
    // invalid_credentials is not retried and never starts another login: 3 requests in all.
    expect(fake.requests).toHaveLength(3);
    expect(sessionStore.getState()).toEqual({ status: 'signedOut' });
    // reLogin signed out; the wrapper did not do it a second time.
    expect(signOuts()).toBe(1);
  });

  it('a request sent while signed out ends in its 401, with no login', async () => {
    const { fake, sessionStore, getConfig } = setup(problem(401, 'unauthorized', false));
    await sessionStore.restore(); // nobody remembered: signed out, nothing sent

    const result = await getConfig();

    expect(result).toMatchObject({ ok: false, failure: { problem: { code: 'unauthorized' } } });
    expect(sent(fake)).toEqual(['GET /config null']);
    expect(sessionStore.getState()).toEqual({ status: 'signedOut' });
  });

  it('two calls whose token expired together: one session_expired, one unauthorized, ONE login', async () => {
    // A fake server with the real server's shape (probe, 1 Nov): the first request with the
    // expired tok_old gets session_expired, every later one unauthorized; tok_new works. The
    // re-login waits for a gate, so both 401s arrive while it is still running.
    let openGate: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      openGate = resolve;
    });
    let oldTokenSeen = 0;
    const server = async (request: Request): Promise<Response> => {
      const path = new URL(request.url).pathname;
      if (request.method === 'POST' && path === '/sessions') {
        await gate;
        return json(201, session('tok_new'));
      }
      if (request.headers.get('Authorization') === 'Bearer tok_new') return json(200, appConfig);
      oldTokenSeen += 1;
      return problem(401, oldTokenSeen === 1 ? 'session_expired' : 'unauthorized', false);
    };
    const { fake, sessionStore, getConfig, signOuts } = setup(
      json(201, session('tok_old')), // signIn
      ...Array.from({ length: 5 }, () => server), // two GETs, one login, two replays
    );
    await sessionStore.signIn('student', PASSWORD);

    const calls = [getConfig(), getConfig()];
    // Let both 401s arrive while the shared login is still waiting.
    await new Promise((resolve) => setTimeout(resolve, 0));
    openGate();
    const results = await Promise.all(calls);

    expect(results.every((r) => r.ok)).toBe(true);
    const lines = sent(fake);
    expect(lines.filter((line) => line.startsWith('POST /sessions'))).toHaveLength(2); // signIn + ONE re-login
    expect(lines.slice(1, 3)).toEqual(['GET /config Bearer tok_old', 'GET /config Bearer tok_old']);
    expect(lines.slice(4)).toEqual(['GET /config Bearer tok_new', 'GET /config Bearer tok_new']);
    expect(sessionStore.getState()).toMatchObject({ status: 'signedIn' });
    expect(signOuts()).toBe(0);
  });

  it('returns the 401 when the re-login fails, and keeps the user signed in', async () => {
    // Re-login gets a 503 three times (login retries); the caller sees the original 401.
    const { sessionStore, getConfig } = setup(
      json(201, session('tok_1')),
      problem(401, 'session_expired', false),
      problem(503, 'unavailable', true),
      problem(503, 'unavailable', true),
      problem(503, 'unavailable', true),
    );
    await sessionStore.signIn('student', PASSWORD);

    const result = await getConfig();

    expect(result).toMatchObject({ ok: false, failure: { problem: { code: 'session_expired' } } });
    expect(sessionStore.getState()).toMatchObject({ status: 'signedIn', username: 'student' });
  });
});
