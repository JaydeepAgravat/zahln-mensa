import { describe, expect, it } from 'vitest';
import { createApi, shareInFlight } from './client';
import { createFakeFetch, json, problem } from './testing/fakeFetch';
import type { AppConfig } from './types';

const config: AppConfig = { minAppVersion: '1.0.0', paymentsEnabled: true };
const expired = () => problem(401, 'session_expired', false);

/**
 * A client whose "login" swaps tok_old for tok_new. `logins` counts how often it ran;
 * `loginResult` decides what it answers.
 */
function setup(
  loginResult: () => Promise<boolean> = () => Promise.resolve(true),
  ...replies: Parameters<typeof createFakeFetch>
) {
  const fake = createFakeFetch(...replies);
  let token = 'tok_old';
  let logins = 0;
  const api = createApi({
    baseUrl: 'https://api.test',
    candidateId: 'c_test',
    appVersion: '1.2.3',
    getToken: () => token,
    fetch: fake.fetch,
    sleep: () => Promise.resolve(),
    onSessionExpired: async () => {
      logins += 1;
      const ok = await loginResult();
      if (ok) token = 'tok_new';
      return ok;
    },
  });
  const getConfig = () => api.call((signal) => api.raw.GET('/config', { signal }), { safe: true });
  return { api, fake, getConfig, logins: () => logins };
}

describe('re-login on session_expired', () => {
  it('logs in again once and replays the request with the new token', async () => {
    const { fake, getConfig, logins } = setup(undefined, expired(), json(200, config));
    expect(await getConfig()).toMatchObject({ ok: true, data: config });
    expect(logins()).toBe(1);
    expect(fake.requests.map((r) => r.headers.get('Authorization'))).toEqual([
      'Bearer tok_old',
      'Bearer tok_new',
    ]);
  });

  it('replays a POST with the same Idempotency-Key and the same body', async () => {
    const { api, fake } = setup(undefined, expired(), json(201, { id: 'pay_1' }));
    await api.call((signal) =>
      api.raw.POST('/orders/{orderId}/payments', {
        params: { path: { orderId: 'ord_1' }, header: { 'Idempotency-Key': 'key-1' } },
        body: { amountCents: 340 },
        signal,
      }),
    );
    expect(fake.requests.map((r) => r.headers.get('Idempotency-Key'))).toEqual(['key-1', 'key-1']);
    expect(await fake.requests[1]?.json()).toEqual({ amountCents: 340 });
  });

  it('does not count the replay as a retry attempt', async () => {
    // 401 → login → then the 3 normal attempts: 503, 503, 200.
    const { fake, getConfig } = setup(
      undefined,
      expired(),
      problem(503, 'unavailable', true),
      problem(503, 'unavailable', true),
      json(200, config),
    );
    expect(await getConfig()).toMatchObject({ ok: true });
    expect(fake.requests).toHaveLength(4);
  });

  it('returns the original 401 when the login answers false', async () => {
    const { fake, getConfig } = setup(() => Promise.resolve(false), expired());
    expect(await getConfig()).toMatchObject({
      ok: false,
      failure: { kind: 'http', problem: { status: 401, code: 'session_expired' } },
    });
    expect(fake.requests).toHaveLength(1);
  });

  it('returns the original 401 when the login throws', async () => {
    const { getConfig } = setup(() => Promise.reject(new Error('offline')), expired());
    expect(await getConfig()).toMatchObject({
      ok: false,
      failure: { kind: 'http', problem: { code: 'session_expired' } },
    });
  });

  it('logs in at most once per call: a second session_expired is returned', async () => {
    const { fake, getConfig, logins } = setup(undefined, expired(), expired());
    expect(await getConfig()).toMatchObject({
      ok: false,
      failure: { kind: 'http', problem: { code: 'session_expired' } },
    });
    expect(logins()).toBe(1);
    expect(fake.requests).toHaveLength(2);
  });

  it('does not log in again on 401 invalid_credentials (a wrong password must not loop)', async () => {
    const { fake, getConfig, logins } = setup(
      undefined,
      problem(401, 'invalid_credentials', false),
    );
    expect(await getConfig()).toMatchObject({
      ok: false,
      failure: { problem: { code: 'invalid_credentials' } },
    });
    expect(logins()).toBe(0);
    expect(fake.requests).toHaveLength(1);
  });

  it('returns the 401 unchanged when the app gave no onSessionExpired', async () => {
    const fake = createFakeFetch(expired());
    const api = createApi({
      baseUrl: 'https://api.test',
      candidateId: 'c_test',
      appVersion: '1.2.3',
      getToken: () => 'tok',
      fetch: fake.fetch,
    });
    const result = await api.call((signal) => api.raw.GET('/config', { signal }));
    expect(result).toMatchObject({ ok: false, failure: { problem: { code: 'session_expired' } } });
    expect(fake.requests).toHaveLength(1);
  });

  it('shares one login between three calls that expire together, then replays all three', async () => {
    // A login that only finishes when the test says so.
    let openGate: (ok: boolean) => void = () => undefined;
    const gate = new Promise<boolean>((resolve) => {
      openGate = resolve;
    });
    const { fake, getConfig, logins } = setup(
      () => gate,
      expired(),
      expired(),
      expired(),
      json(200, config),
      json(200, config),
      json(200, config),
    );
    const calls = [getConfig(), getConfig(), getConfig()];
    // Let all three 401s arrive while the login is still running.
    await new Promise((resolve) => setTimeout(resolve, 0));
    openGate(true);

    const results = await Promise.all(calls);
    expect(results.every((r) => r.ok)).toBe(true);
    expect(logins()).toBe(1);
    expect(fake.requests).toHaveLength(6);
    expect(fake.requests.slice(3).map((r) => r.headers.get('Authorization'))).toEqual([
      'Bearer tok_new',
      'Bearer tok_new',
      'Bearer tok_new',
    ]);
  });

  it('starts a fresh login for an expiry after the shared one has finished', async () => {
    const { getConfig, logins } = setup(
      undefined,
      expired(),
      json(200, config),
      expired(),
      json(200, config),
    );
    await getConfig();
    await getConfig();
    expect(logins()).toBe(2);
  });
});

// The server answers session_expired only to the FIRST request with an expired token; every
// later request with that token gets 401 unauthorized (probe, 1 Nov). So unauthorized gets the
// same one re-login and replay.
describe('re-login on unauthorized', () => {
  const unauthorized = () => problem(401, 'unauthorized', false);

  it('logs in again once and replays the request with the new token', async () => {
    const { fake, getConfig, logins } = setup(undefined, unauthorized(), json(200, config));
    expect(await getConfig()).toMatchObject({ ok: true, data: config });
    expect(logins()).toBe(1);
    expect(fake.requests.map((r) => r.headers.get('Authorization'))).toEqual([
      'Bearer tok_old',
      'Bearer tok_new',
    ]);
  });

  it('returns the 401 when the replay with the fresh token is refused too, without a second login', async () => {
    const { fake, getConfig, logins } = setup(undefined, unauthorized(), unauthorized());
    expect(await getConfig()).toMatchObject({
      ok: false,
      failure: { kind: 'http', problem: { status: 401, code: 'unauthorized' } },
    });
    expect(logins()).toBe(1);
    expect(fake.requests).toHaveLength(2);
  });

  it('returns the original 401 when the login answers false', async () => {
    const { fake, getConfig } = setup(() => Promise.resolve(false), unauthorized());
    expect(await getConfig()).toMatchObject({
      ok: false,
      failure: { problem: { code: 'unauthorized' } },
    });
    expect(fake.requests).toHaveLength(1);
  });

  it('returns the 401 unchanged when the app gave no onSessionExpired', async () => {
    const fake = createFakeFetch(unauthorized());
    const api = createApi({
      baseUrl: 'https://api.test',
      candidateId: 'c_test',
      appVersion: '1.2.3',
      getToken: () => 'tok',
      fetch: fake.fetch,
    });
    const result = await api.call((signal) => api.raw.GET('/config', { signal }));
    expect(result).toMatchObject({ ok: false, failure: { problem: { code: 'unauthorized' } } });
    expect(fake.requests).toHaveLength(1);
  });
});

describe('shareInFlight', () => {
  it('runs the task once for callers that arrive while it runs', async () => {
    let runs = 0;
    const shared = shareInFlight(async () => {
      runs += 1;
      await Promise.resolve();
      return true;
    });
    expect(await Promise.all([shared(), shared(), shared()])).toEqual([true, true, true]);
    expect(runs).toBe(1);
  });

  it('turns a throw into false', async () => {
    const shared = shareInFlight(() => Promise.reject(new Error('boom')));
    expect(await shared()).toBe(false);
  });
});
