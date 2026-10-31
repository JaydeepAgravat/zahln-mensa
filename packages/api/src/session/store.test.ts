import { describe, expect, it } from 'vitest';
import { createApi, type ApiConfig } from '../client';
import { createFakeFetch, json, networkError, problem } from '../testing/fakeFetch';
import type { Session } from '../types';
import { memoryCredentials, type CredentialStore } from './credentials';
import { createSessionStore, isAuthRejected, type SessionStoreDeps } from './store';

// Any password: the store sends what it is given and never reads it.
const PASSWORD = 'pw_test';

const session = (token: string): Session => ({
  accessToken: token,
  tokenType: 'Bearer',
  expiresAt: '2026-10-30T10:05:00Z',
  user: { id: 'usr_student', displayName: 'Test Student', role: 'student', priceGroup: 'student' },
});

/**
 * A store whose login client answers with `replies`, in order. It can restore with PASSWORD,
 * like the two Expo apps; `withoutRestore` builds one that cannot, like the dashboard.
 */
function setup(credentials: CredentialStore, ...replies: Parameters<typeof createFakeFetch>) {
  return build({ credentials, passwordForRestore: () => PASSWORD }, replies);
}

function build(
  deps: Omit<SessionStoreDeps, 'loginApi'>,
  replies: Parameters<typeof createFakeFetch>,
) {
  const fake = createFakeFetch(...replies);
  const config: ApiConfig = {
    baseUrl: 'https://api.test',
    candidateId: 'c_test',
    appVersion: '1.0.0',
    getToken: () => null,
    fetch: fake.fetch,
    // Retries wait for nothing, so a test never sleeps.
    sleep: () => Promise.resolve(),
  };
  const store = createSessionStore({ ...deps, loginApi: createApi(config) });
  return { fake, store };
}

function withoutRestore(
  credentials: CredentialStore,
  ...replies: Parameters<typeof createFakeFetch>
) {
  return build({ credentials }, replies);
}

describe('signIn', () => {
  it('keeps the token in memory and remembers the username', async () => {
    const credentials = memoryCredentials();
    const { fake, store } = setup(credentials, json(201, session('tok_1')));

    expect(await store.signIn('student', PASSWORD)).toEqual({ ok: true });

    expect(store.getToken()).toBe('tok_1');
    expect(store.getState()).toMatchObject({ status: 'signedIn', username: 'student' });
    expect(await credentials.getUsername()).toBe('student');
    // The password given to signIn, sent as the login body.
    expect(await fake.requests[0]?.json()).toEqual({ username: 'student', password: PASSWORD });
  });

  it('keeps the password in memory only: not in the state, not in the CredentialStore', async () => {
    const credentials = memoryCredentials();
    const { store } = setup(credentials, json(201, session('tok_1')));

    await store.signIn('student', 'pw_only_in_memory');

    // The state is what every screen (and the dev tools) can read.
    expect(JSON.stringify(store.getState())).not.toContain('pw_only_in_memory');
    // A CredentialStore has no place for a password at all; the username is all it got.
    expect(await credentials.getUsername()).toBe('student');
  });

  it('stores nothing when the server says invalid_credentials', async () => {
    const credentials = memoryCredentials();
    const { store } = setup(credentials, problem(401, 'invalid_credentials', false));

    const result = await store.signIn('student', PASSWORD);

    expect(result).toMatchObject({
      ok: false,
      failure: { kind: 'http', problem: { code: 'invalid_credentials' } },
    });
    expect(store.getToken()).toBeNull();
    expect(await credentials.getUsername()).toBeNull();
  });

  it('tells every subscriber about the change', async () => {
    const { store } = setup(memoryCredentials(), json(201, session('tok_1')));
    const seen: string[] = [];
    const stop = store.subscribe(() => seen.push(store.getState().status));

    await store.signIn('student', PASSWORD);
    stop();
    await store.signOut();

    expect(seen).toEqual(['signedIn']);
  });
});

describe('signOut', () => {
  it('forgets the token and the username', async () => {
    const credentials = memoryCredentials();
    const { store } = setup(credentials, json(201, session('tok_1')));
    await store.signIn('student', PASSWORD);

    await store.signOut();

    expect(store.getState()).toEqual({ status: 'signedOut' });
    expect(store.getToken()).toBeNull();
    expect(await credentials.getUsername()).toBeNull();
  });

  it('tells the app once, after the state is already signed out', async () => {
    const fake = createFakeFetch(json(201, session('tok_1')));
    const seen: string[] = [];
    const store = createSessionStore({
      loginApi: createApi({
        baseUrl: 'https://api.test',
        candidateId: 'c_test',
        appVersion: '1.0.0',
        getToken: () => null,
        fetch: fake.fetch,
      }),
      credentials: memoryCredentials(),
      onSignOut: () => seen.push(store.getState().status),
    });
    await store.signIn('student', PASSWORD);

    await store.signOut();

    expect(seen).toEqual(['signedOut']);
  });
});

describe('restore', () => {
  it('starts in "restoring", so the app shows neither screen yet', () => {
    const { store } = setup(memoryCredentials());
    expect(store.getState()).toEqual({ status: 'restoring' });
  });

  it('signs the remembered user in silently', async () => {
    const { fake, store } = setup(memoryCredentials('staff'), json(201, session('tok_1')));

    await store.restore();

    expect(store.getState()).toMatchObject({ status: 'signedIn', username: 'staff' });
    expect(await fake.requests[0]?.json()).toEqual({ username: 'staff', password: PASSWORD });
  });

  it('stays signed out, without a request, when nobody is remembered', async () => {
    const { fake, store } = setup(memoryCredentials());

    await store.restore();

    expect(store.getState()).toEqual({ status: 'signedOut' });
    expect(fake.requests).toHaveLength(0);
  });

  it('asks the app for the password of the remembered user', async () => {
    const asked: string[] = [];
    const { fake, store } = build(
      {
        credentials: memoryCredentials('cashier-campus-1'),
        passwordForRestore: (username) => {
          asked.push(username);
          return 'pw_from_app';
        },
      },
      [json(201, session('tok_1'))],
    );

    await store.restore();

    expect(asked).toEqual(['cashier-campus-1']);
    expect(await fake.requests[0]?.json()).toEqual({
      username: 'cashier-campus-1',
      password: 'pw_from_app',
    });
  });

  it('stays signed out, without a request, when the app cannot give the password back', async () => {
    // The dashboard's case: it passes no passwordForRestore, so a reload shows the login form.
    const credentials = memoryCredentials('finance');
    const { fake, store } = withoutRestore(credentials);

    await store.restore();

    expect(store.getState()).toEqual({ status: 'signedOut' });
    expect(fake.requests).toHaveLength(0);
    // Not forgotten: nothing was wrong with the user, the app only lacks the password.
    expect(await credentials.getUsername()).toBe('finance');
  });

  it('stays signed out when passwordForRestore answers null', async () => {
    const { fake, store } = build(
      { credentials: memoryCredentials('student'), passwordForRestore: () => null },
      [],
    );

    await store.restore();

    expect(store.getState()).toEqual({ status: 'signedOut' });
    expect(fake.requests).toHaveLength(0);
  });

  it('forgets a username the server rejects', async () => {
    const credentials = memoryCredentials('student');
    const { store } = setup(credentials, problem(401, 'invalid_credentials', false));

    await store.restore();

    expect(store.getState()).toEqual({ status: 'signedOut' });
    expect(await credentials.getUsername()).toBeNull();
  });

  it('keeps the username after "no connection", so the next start tries again', async () => {
    const credentials = memoryCredentials('student');
    // login is retried (3 attempts), so three network errors.
    const { store } = setup(credentials, networkError(), networkError(), networkError());

    await store.restore();

    expect(store.getState()).toEqual({ status: 'signedOut' });
    expect(await credentials.getUsername()).toBe('student');
  });

  it('logs in only once when called twice', async () => {
    const { fake, store } = setup(memoryCredentials('guest'), json(201, session('tok_1')));

    await Promise.all([store.restore(), store.restore()]);

    expect(fake.requests).toHaveLength(1);
  });
});

describe('reLogin', () => {
  it('returns false, without a request, when nobody is signed in', async () => {
    const { fake, store } = setup(memoryCredentials());
    await store.restore();

    expect(await store.reLogin()).toBe(false);
    expect(fake.requests).toHaveLength(0);
  });

  it('swaps in a new token for the same user', async () => {
    const { store } = setup(
      memoryCredentials(),
      json(201, session('tok_1')),
      json(201, session('tok_2')),
    );
    await store.signIn('student', PASSWORD);

    expect(await store.reLogin()).toBe(true);
    expect(store.getToken()).toBe('tok_2');
  });

  it('logs in again with the password given at sign-in', async () => {
    const { fake, store } = setup(
      memoryCredentials(),
      json(201, session('tok_1')),
      json(201, session('tok_2')),
    );
    await store.signIn('cashier-nord-1', 'pw_typed');

    await store.reLogin();

    expect(await fake.requests[1]?.json()).toEqual({
      username: 'cashier-nord-1',
      password: 'pw_typed',
    });
  });

  it('logs in again with the restored password after a restart', async () => {
    const { fake, store } = setup(
      memoryCredentials('staff'),
      json(201, session('tok_1')),
      json(201, session('tok_2')),
    );
    await store.restore();

    expect(await store.reLogin()).toBe(true);
    expect(await fake.requests[1]?.json()).toEqual({ username: 'staff', password: PASSWORD });
  });

  it('signs out when the server rejects the login', async () => {
    const credentials = memoryCredentials();
    const { store } = setup(
      credentials,
      json(201, session('tok_1')),
      problem(401, 'invalid_credentials', false),
    );
    await store.signIn('student', PASSWORD);

    expect(await store.reLogin()).toBe(false);
    expect(store.getState()).toEqual({ status: 'signedOut' });
    expect(await credentials.getUsername()).toBeNull();
  });

  it('does not sign back in a user who signed out while the login ran', async () => {
    const { store } = setup(
      memoryCredentials(),
      json(201, session('tok_1')),
      json(201, session('tok_2')),
    );
    await store.signIn('student', PASSWORD);

    const pending = store.reLogin();
    await store.signOut();

    expect(await pending).toBe(false);
    expect(store.getState()).toEqual({ status: 'signedOut' });
  });
});

describe('isAuthRejected', () => {
  it.each([
    ['invalid_credentials', true],
    ['unauthorized', true],
    ['session_expired', false],
  ])('401 %s → %s', (code, expected) => {
    const failure = {
      kind: 'http' as const,
      problem: { code, status: 401, retryable: false, title: code, detail: null },
    };
    expect(isAuthRejected(failure)).toBe(expected);
  });

  it('is false without an answer', () => {
    expect(isAuthRejected({ kind: 'timeout' })).toBe(false);
  });
});
