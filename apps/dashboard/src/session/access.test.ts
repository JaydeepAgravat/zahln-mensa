// The dashboard sign-in end to end: the real session store from @mensa/api, a scripted server.
import { createSessionApi, memoryCredentials, type Session, type UserRole } from '@mensa/api';
import { createFakeFetch, json, networkError, problem } from '@mensa/api/testing';
import { describe, expect, it } from 'vitest';
import { hasDashboardAccess, signInToDashboard } from './access';

const session = (role: UserRole): Session => ({
  accessToken: `tok_${role}`,
  tokenType: 'Bearer',
  expiresAt: '2026-10-31T10:05:00Z',
  user: { id: `usr_${role}`, displayName: `Test ${role}`, role, priceGroup: null },
});

function setup(...replies: Parameters<typeof createFakeFetch>) {
  const fake = createFakeFetch(...replies);
  const { sessionStore } = createSessionApi(
    {
      baseUrl: 'https://api.test',
      candidateId: 'c_test',
      appVersion: '1.0.0',
      fetch: fake.fetch,
      sleep: () => Promise.resolve(),
    },
    { credentials: memoryCredentials() },
  );
  return { fake, sessionStore };
}

describe('hasDashboardAccess', () => {
  it.each<[UserRole, boolean]>([
    ['finance', true],
    ['cashier', false],
    ['student', false],
    ['staff', false],
    ['guest', false],
  ])('%s → %s', (role, expected) => {
    expect(hasDashboardAccess(session(role))).toBe(expected);
  });
});

describe('signInToDashboard', () => {
  it('keeps a finance session', async () => {
    const { fake, sessionStore } = setup(json(201, session('finance')));
    expect(await signInToDashboard(sessionStore, 'finance', 'pw')).toEqual({ ok: true });
    expect(sessionStore.getState()).toMatchObject({ status: 'signedIn', username: 'finance' });
    expect(sessionStore.getToken()).toBe('tok_finance');
    // One login, nothing else.
    expect(fake.requests).toHaveLength(1);
  });

  it('signs a cashier straight out again and says why', async () => {
    const { sessionStore } = setup(json(201, session('cashier')));
    expect(await signInToDashboard(sessionStore, 'cashier-campus-1', 'pw')).toEqual({
      ok: false,
      error: { kind: 'notFinance' },
    });
    expect(sessionStore.getState()).toEqual({ status: 'signedOut' });
    expect(sessionStore.getToken()).toBeNull();
  });

  it('maps a wrong password to wrongCredentials', async () => {
    const { sessionStore } = setup(problem(401, 'invalid_credentials', false));
    expect(await signInToDashboard(sessionStore, 'finance', 'wrong')).toEqual({
      ok: false,
      error: { kind: 'wrongCredentials' },
    });
    expect(sessionStore.getToken()).toBeNull();
  });

  it('maps no connection to offline', async () => {
    // A login is a safe call: the client tries three times before it gives up.
    const { sessionStore } = setup(networkError(), networkError(), networkError());
    expect(await signInToDashboard(sessionStore, 'finance', 'pw')).toEqual({
      ok: false,
      error: { kind: 'offline' },
    });
  });
});
