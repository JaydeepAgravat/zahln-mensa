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
  const { api, sessionStore } = createSessionApi(
    {
      baseUrl: 'https://api.test',
      candidateId: 'c_test',
      appVersion: '1.0.0',
      fetch: fake.fetch,
      sleep: () => Promise.resolve(),
    },
    { credentials },
  );
  const getConfig = () => api.call((signal) => api.raw.GET('/config', { signal }), { safe: true });
  return { fake, credentials, sessionStore, getConfig };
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

  it('signs out when the server says unauthorized', async () => {
    const { credentials, sessionStore, getConfig } = setup(
      json(201, session('tok_1')),
      problem(401, 'unauthorized', false),
    );
    await sessionStore.signIn('student', PASSWORD);

    const result = await getConfig();

    expect(result).toMatchObject({ ok: false, failure: { problem: { code: 'unauthorized' } } });
    expect(sessionStore.getState()).toEqual({ status: 'signedOut' });
    expect(await credentials.getUsername()).toBeNull();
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
