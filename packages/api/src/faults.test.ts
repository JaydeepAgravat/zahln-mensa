import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApi } from './client';
import { createFaultMiddleware, createFaultSettings, type FaultOptions } from './faults';
import { matchesTarget, type FaultTarget } from './faultSpec';
import { createFakeFetch, json, problem } from './testing/fakeFetch';
import type { AppConfig, Order } from './types';

const BASE = 'https://api.test';
const config: AppConfig = { minAppVersion: '1.0.0', paymentsEnabled: true };
const order: Order = {
  id: 'ord_1',
  status: 'open',
  mensa: { id: 'm1', name: 'Mensa am Campus' },
  till: { id: 't1', name: 'Till 1' },
  items: [],
  qrPayload: 'zahln://pay?order=ord_1',
  currency: 'EUR',
  amountCents: 340,
  createdAt: '2026-10-29T10:10:00Z',
  expiresAt: '2026-10-29T10:15:00Z',
  version: 4,
};

/** A client with the fault middleware on a fake fetch; `faults` is the panel's object. */
function setup(
  replies: Parameters<typeof createFakeFetch>,
  extra: Partial<FaultOptions> & { onSessionExpired?: () => Promise<boolean> } = {},
) {
  const fake = createFakeFetch(...replies);
  const faults = createFaultSettings();
  const { onSessionExpired, ...faultOptions } = extra;
  const api = createApi({
    baseUrl: BASE,
    candidateId: 'c_test',
    appVersion: '1.2.3',
    getToken: () => 'tok',
    fetch: fake.fetch,
    sleep: () => Promise.resolve(),
    ...(onSessionExpired === undefined ? {} : { onSessionExpired }),
  });
  api.raw.use(createFaultMiddleware(faults, { baseUrl: BASE, ...faultOptions }));
  const getConfig = () => api.call((signal) => api.raw.GET('/config', { signal }));
  const getOrder = () =>
    api.call((signal) =>
      api.raw.GET('/orders/{orderId}', { params: { path: { orderId: 'ord_1' } }, signal }),
    );
  const pay = (key: string) =>
    api.call((signal) =>
      api.raw.POST('/orders/{orderId}/payments', {
        params: { path: { orderId: 'ord_1' }, header: { 'Idempotency-Key': key } },
        body: { amountCents: 340 },
        signal,
      }),
    );
  return { api, fake, faults, getConfig, getOrder, pay };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('fault middleware', () => {
  it('changes nothing while every fault is off', async () => {
    const { fake, getOrder } = setup([json(200, order)]);
    expect(await getOrder()).toMatchObject({ ok: true, data: order, replayed: false });
    expect(fake.requests).toHaveLength(1);
  });

  it('latencyMs: waits that long, then sends for real', async () => {
    const waits: number[] = [];
    const { fake, faults, getConfig } = setup([json(200, config)], {
      sleep: (ms) => {
        waits.push(ms);
        return Promise.resolve();
      },
    });
    faults.latencyMs = 3000;
    expect(await getConfig()).toMatchObject({ ok: true });
    expect(waits).toEqual([3000]);
    expect(fake.requests).toHaveLength(1);
  });

  it('latencyMs: a time limit shorter than the latency ends the call as timeout, unsent', async () => {
    vi.useFakeTimers();
    const { api, fake, faults } = setup([]);
    faults.latencyMs = 10_000;
    const pending = api.call((signal) => api.raw.GET('/config', { signal }), { timeoutMs: 1000 });
    await vi.advanceTimersByTimeAsync(1000);
    expect(await pending).toEqual({ ok: false, failure: { kind: 'timeout' } });
    expect(fake.requests).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('failBefore once: 503 unavailable without sending, then switches itself off', async () => {
    const { fake, faults, getConfig } = setup([json(200, config)]);
    faults.failBefore = 'once';
    expect(await getConfig()).toMatchObject({
      ok: false,
      failure: { kind: 'http', problem: { status: 503, code: 'unavailable', retryable: true } },
    });
    expect(fake.requests).toHaveLength(0);
    expect(faults.failBefore).toBe('off');
    expect(await getConfig()).toMatchObject({ ok: true });
  });

  it('failBefore always: keeps failing', async () => {
    const { fake, faults, getConfig } = setup([]);
    faults.failBefore = 'always';
    await getConfig();
    await getConfig();
    expect(faults.failBefore).toBe('always');
    expect(fake.requests).toHaveLength(0);
  });

  it('loseAfter: the server got the request, the caller gets 504 timeout', async () => {
    const { fake, faults, pay } = setup([json(201, { id: 'pay_1', status: 'pending' })]);
    faults.loseAfter = 'once';
    expect(await pay('key-1')).toMatchObject({
      ok: false,
      failure: { kind: 'http', problem: { status: 504, code: 'timeout' } },
    });
    expect(fake.requests).toHaveLength(1);
  });

  it('drop: no answer, the call ends as timeout and nothing is sent', async () => {
    vi.useFakeTimers();
    const { fake, faults, getConfig } = setup([]);
    faults.drop = 'once';
    const pending = getConfig();
    await vi.advanceTimersByTimeAsync(8000);
    expect(await pending).toEqual({ ok: false, failure: { kind: 'timeout' } });
    expect(fake.requests).toHaveLength(0);
  });

  it('staleRead: hands back the body with version − 1', async () => {
    const { faults, getOrder } = setup([json(200, order)]);
    faults.staleRead = 'once';
    expect(await getOrder()).toMatchObject({ ok: true, data: { ...order, version: 3 } });
    expect(faults.staleRead).toBe('off');
  });

  it('staleRead: leaves a body without version alone and stays armed', async () => {
    const { faults, getConfig } = setup([json(200, config)]);
    faults.staleRead = 'once';
    expect(await getConfig()).toMatchObject({ ok: true, data: config });
    expect(faults.staleRead).toBe('once');
  });

  it('expireSession: 401 session_expired without sending', async () => {
    const { fake, faults, getConfig } = setup([]);
    faults.expireSession = 'once';
    expect(await getConfig()).toMatchObject({
      ok: false,
      failure: { kind: 'http', problem: { status: 401, code: 'session_expired' } },
    });
    expect(fake.requests).toHaveLength(0);
  });

  it('expireSession once with a re-login: the client logs in and the replay goes through', async () => {
    let logins = 0;
    const { fake, faults, getConfig } = setup([json(200, config)], {
      onSessionExpired: () => {
        logins += 1;
        return Promise.resolve(true);
      },
    });
    faults.expireSession = 'once';
    expect(await getConfig()).toMatchObject({ ok: true });
    expect(logins).toBe(1);
    expect(fake.requests).toHaveLength(1);
  });

  it('duplicate: the second request with the same key gets the stored answer, marked replayed, unsent', async () => {
    const first = { id: 'pay_1', status: 'pending' };
    const { fake, faults, pay } = setup([json(201, first)]);
    faults.duplicate = 'always';
    expect(await pay('key-1')).toMatchObject({ ok: true, data: first, replayed: false });
    expect(await pay('key-1')).toMatchObject({ ok: true, data: first, replayed: true });
    expect(fake.requests).toHaveLength(1);
  });

  it('duplicate: a different key is sent for real', async () => {
    const { fake, faults, pay } = setup([json(201, { id: 'pay_1' }), json(201, { id: 'pay_2' })]);
    faults.duplicate = 'always';
    await pay('key-1');
    expect(await pay('key-2')).toMatchObject({ ok: true, data: { id: 'pay_2' }, replayed: false });
    expect(fake.requests).toHaveLength(2);
  });

  it('loseAfter + duplicate: the answer is lost, the same-key retry gets it replayed', async () => {
    const first = { id: 'pay_1', status: 'pending' };
    const { fake, faults, pay } = setup([json(201, first)]);
    faults.loseAfter = 'once';
    faults.duplicate = 'once';
    expect(await pay('key-1')).toMatchObject({
      ok: false,
      failure: { problem: { code: 'timeout' } },
    });
    expect(await pay('key-1')).toMatchObject({ ok: true, data: first, replayed: true });
    expect(fake.requests).toHaveLength(1);
  });

  it('match: only matching requests get faults, and others do not use up a once', async () => {
    const { fake, faults, getConfig, pay } = setup([json(200, config)], {
      match: (request) => request.method === 'POST',
    });
    faults.failBefore = 'once';
    expect(await getConfig()).toMatchObject({ ok: true });
    expect(faults.failBefore).toBe('once');
    expect(await pay('key-1')).toMatchObject({
      ok: false,
      failure: { problem: { code: 'unavailable' } },
    });
    expect(fake.requests).toHaveLength(1);
  });

  it('never touches requests to another server', async () => {
    const { api, fake, faults } = setup([json(200, config)]);
    faults.failBefore = 'always';
    const result = await api.call((signal) =>
      api.raw.GET('/config', { baseUrl: 'https://other.test', signal }),
    );
    expect(result).toMatchObject({ ok: true });
    expect(fake.requests[0]?.url).toBe('https://other.test/config');
  });

  // Added 1 Nov (U1): the combinations and edges the tests above do not reach.

  it('drop once: the first call times out unsent, the next one goes through', async () => {
    vi.useFakeTimers();
    const { fake, faults, getConfig } = setup([json(200, config)]);
    faults.drop = 'once';
    const first = getConfig();
    await vi.advanceTimersByTimeAsync(8000);
    expect(await first).toEqual({ ok: false, failure: { kind: 'timeout' } });
    expect(faults.drop).toBe('off');
    expect(await getConfig()).toMatchObject({ ok: true, data: config });
    expect(fake.requests).toHaveLength(1);
  });

  it('latencyMs + a once fault: waits first, then the fault fires, and the wait stays on', async () => {
    const waits: number[] = [];
    const { fake, faults, getConfig } = setup([json(200, config)], {
      sleep: (ms) => {
        waits.push(ms);
        return Promise.resolve();
      },
    });
    faults.latencyMs = 1500;
    faults.failBefore = 'once';
    expect(await getConfig()).toMatchObject({ ok: false, failure: { problem: { status: 503 } } });
    expect(waits).toEqual([1500]);
    // The second call waits again (latency is not a once fault) and is sent for real.
    expect(await getConfig()).toMatchObject({ ok: true });
    expect(waits).toEqual([1500, 1500]);
    expect(fake.requests).toHaveLength(1);
  });

  it('checks expireSession, then failBefore, then drop: one once fault per request', async () => {
    vi.useFakeTimers();
    const { fake, faults, getConfig } = setup([json(200, config)]);
    faults.expireSession = 'once';
    faults.failBefore = 'once';
    faults.drop = 'once';

    expect(await getConfig()).toMatchObject({ failure: { problem: { status: 401 } } });
    // Only the fault that fired switched off; the later ones are still armed.
    expect(faults).toMatchObject({ expireSession: 'off', failBefore: 'once', drop: 'once' });

    expect(await getConfig()).toMatchObject({ failure: { problem: { status: 503 } } });
    expect(faults).toMatchObject({ failBefore: 'off', drop: 'once' });

    const third = getConfig();
    await vi.advanceTimersByTimeAsync(8000);
    expect(await third).toEqual({ ok: false, failure: { kind: 'timeout' } });

    expect(await getConfig()).toMatchObject({ ok: true });
    expect(fake.requests).toHaveLength(1);
  });

  it('staleRead: leaves an error answer alone, even with a version, and stays armed', async () => {
    const { faults, getOrder } = setup([json(409, order)]);
    faults.staleRead = 'once';
    expect(await getOrder()).toMatchObject({ ok: false, failure: { kind: 'http' } });
    expect(faults.staleRead).toBe('once');
  });

  it('duplicate: a refusal (4xx) is a decision, so the same-key retry gets it replayed', async () => {
    const { fake, faults, pay } = setup([problem(409, 'order_not_payable', false)]);
    faults.duplicate = 'always';
    expect(await pay('key-1')).toMatchObject({
      ok: false,
      failure: { problem: { status: 409, code: 'order_not_payable' } },
    });
    expect(await pay('key-1')).toMatchObject({
      ok: false,
      failure: { problem: { status: 409, code: 'order_not_payable' } },
    });
    expect(fake.requests).toHaveLength(1);
  });

  it('duplicate: a real 5xx is not remembered, so the same-key retry reaches the server', async () => {
    const first = { id: 'pay_1', status: 'pending' };
    const { fake, faults, pay } = setup([problem(503, 'unavailable', true), json(201, first)]);
    faults.duplicate = 'always';
    expect(await pay('key-1')).toMatchObject({ ok: false, failure: { problem: { status: 503 } } });
    expect(await pay('key-1')).toMatchObject({ ok: true, data: first, replayed: false });
    // From now on the 201 is the stored answer.
    expect(await pay('key-1')).toMatchObject({ ok: true, data: first, replayed: true });
    expect(fake.requests).toHaveLength(2);
  });

  it('expireSession always: one re-login, then the client gives up with the 401', async () => {
    let logins = 0;
    const { fake, faults, getConfig } = setup([], {
      onSessionExpired: () => {
        logins += 1;
        return Promise.resolve(true);
      },
    });
    faults.expireSession = 'always';
    expect(await getConfig()).toMatchObject({
      ok: false,
      failure: { kind: 'http', problem: { status: 401, code: 'session_expired' } },
    });
    // call.ts logs in once per call; the replay's 401 is returned, no loop.
    expect(logins).toBe(1);
    expect(fake.requests).toHaveLength(0);
  });

  // Added 1 Nov (U2): the kill switch and the forced update.

  it('paused: 503 payments_disabled without sending, not retryable, then switches itself off', async () => {
    const { fake, faults, pay } = setup([json(201, { id: 'pay_1' })]);
    faults.paused = 'once';
    expect(await pay('key-1')).toEqual({
      ok: false,
      failure: {
        kind: 'http',
        problem: {
          code: 'payments_disabled',
          title: 'Payments are paused.',
          status: 503,
          retryable: false,
          detail: null,
        },
      },
    });
    expect(fake.requests).toHaveLength(0);
    expect(faults.paused).toBe('off');
    expect(await pay('key-1')).toMatchObject({ ok: true });
  });

  it('paused is per target: an unmatched request is sent and does not use up the once', async () => {
    const { fake, faults, getConfig } = setup([json(200, config)], {
      match: (request) => request.method === 'POST',
    });
    faults.paused = 'once';
    expect(await getConfig()).toMatchObject({ ok: true });
    expect(faults.paused).toBe('once');
    expect(fake.requests).toHaveLength(1);
  });

  it('appVersion: every request is sent with that X-App-Version, matched or not', async () => {
    const { fake, faults, getConfig, pay } = setup([json(200, config), json(201, { id: 'p' })], {
      match: (request) => request.method === 'POST',
    });
    faults.appVersion = '0.9.0';
    await getConfig();
    await pay('key-1');
    expect(fake.requests.map((r) => r.headers.get('X-App-Version'))).toEqual(['0.9.0', '0.9.0']);
  });

  it('appVersion: off sends the real version, and the switch never uses up a once', async () => {
    const { fake, faults, getConfig } = setup([json(200, config), json(200, config)], {
      match: (request) => request.method === 'POST',
    });
    await getConfig();
    faults.appVersion = '0.9.0';
    faults.failBefore = 'once';
    await getConfig();
    expect(fake.requests.map((r) => r.headers.get('X-App-Version'))).toEqual(['1.2.3', '0.9.0']);
    expect(faults).toMatchObject({ appVersion: '0.9.0', failBefore: 'once' });
  });

  it('paymentsEnabled and minAppVersion: GET /config answers with them, other fields kept', async () => {
    const real = { ...config, extra: 'kept' };
    const { faults, getConfig } = setup([json(200, real), json(200, real)]);
    faults.paymentsEnabled = false;
    expect(await getConfig()).toMatchObject({
      ok: true,
      data: { minAppVersion: '1.0.0', paymentsEnabled: false, extra: 'kept' },
    });
    faults.paymentsEnabled = null;
    faults.minAppVersion = '99.0.0';
    expect(await getConfig()).toMatchObject({
      ok: true,
      data: { minAppVersion: '99.0.0', paymentsEnabled: true, extra: 'kept' },
    });
  });

  it('the config switches ignore match, and leave every other body alone', async () => {
    const { faults, getConfig, getOrder } = setup([json(200, config), json(200, order)], {
      match: () => false,
    });
    faults.paymentsEnabled = false;
    faults.minAppVersion = '99.0.0';
    expect(await getConfig()).toMatchObject({
      ok: true,
      data: { minAppVersion: '99.0.0', paymentsEnabled: false },
    });
    expect(await getOrder()).toMatchObject({ ok: true, data: order });
  });

  it('the config switches leave an error answer to /config alone', async () => {
    const { faults, getConfig } = setup([problem(503, 'unavailable', false)]);
    faults.paymentsEnabled = false;
    expect(await getConfig()).toMatchObject({
      ok: false,
      failure: { problem: { status: 503, code: 'unavailable' } },
    });
  });

  // The regexes in faultSpec.test.ts run on hand-written URLs; these run on the URLs the real
  // client builds, so a change in how openapi-fetch writes them would show up here.
  it.each<[FaultTarget, boolean, boolean]>([
    // target, GET /orders/ord_1 touched, POST /orders/ord_1/payments touched
    ['orderRead', true, false],
    ['pay', false, true],
    ['all', true, true],
  ])(
    'match with matchesTarget(%s) on the URLs the client builds',
    async (target, read, payTouched) => {
      // Each request gets the answer that fits it, whichever of the two is sent.
      const reply = (request: Request) =>
        request.method === 'GET' ? json(200, order) : json(201, { id: 'pay_1' });
      const { faults, getOrder, pay } = setup([reply, reply], {
        match: (request) => matchesTarget(target, request.method, request.url),
      });
      faults.failBefore = 'always';
      expect((await getOrder()).ok).toBe(!read);
      expect((await pay('key-1')).ok).toBe(!payTouched);
    },
  );
});
