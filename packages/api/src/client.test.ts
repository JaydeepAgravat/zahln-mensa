import { describe, expect, expectTypeOf, it, vi } from 'vitest';
import { ACCEPT, createApi, type ApiConfig } from './client';
import { createFakeFetch, json, never, problem } from './testing/fakeFetch';
import type { Order } from './types';

const DATE = 'Thu, 29 Oct 2026 10:15:30 GMT';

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
  version: 1,
};

/** A client wired to a fake fetch; `token` and `observed` let tests steer and inspect it. */
function setup(...replies: Parameters<typeof createFakeFetch>) {
  const fake = createFakeFetch(...replies);
  const observed: (string | null | undefined)[] = [];
  let token: string | null = null;
  const config: ApiConfig = {
    baseUrl: 'https://api.test',
    candidateId: 'c_test',
    appVersion: '1.2.3',
    getToken: () => token,
    clock: { observe: (date) => observed.push(date) },
    fetch: fake.fetch,
  };
  return {
    api: createApi(config),
    fake,
    observed,
    setToken: (t: string | null) => {
      token = t;
    },
  };
}

describe('createApi', () => {
  it('sends candidate id, app version and Accept on every request', async () => {
    const { api, fake } = setup(json(200, order));
    await api.raw.GET('/orders/{orderId}', { params: { path: { orderId: 'ord_1' } } });

    const sent = fake.requests[0];
    expect(sent?.url).toBe('https://api.test/orders/ord_1');
    expect(sent?.method).toBe('GET');
    expect(sent?.headers.get('X-Candidate-Id')).toBe('c_test');
    expect(sent?.headers.get('X-App-Version')).toBe('1.2.3');
    expect(sent?.headers.get('Accept')).toBe(ACCEPT);
  });

  it('sends no Authorization header while logged out', async () => {
    const { api, fake } = setup(json(200, { minAppVersion: '1.0.0', paymentsEnabled: true }));
    await api.raw.GET('/config');
    expect(fake.requests[0]?.headers.has('Authorization')).toBe(false);
  });

  it('asks getToken on every request, so a new token is used at once', async () => {
    const { api, fake, setToken } = setup(json(200, order), json(200, order));
    setToken('tok_1');
    await api.raw.GET('/orders/{orderId}', { params: { path: { orderId: 'ord_1' } } });
    setToken('tok_2');
    await api.raw.GET('/orders/{orderId}', { params: { path: { orderId: 'ord_1' } } });

    expect(fake.requests[0]?.headers.get('Authorization')).toBe('Bearer tok_1');
    expect(fake.requests[1]?.headers.get('Authorization')).toBe('Bearer tok_2');
  });

  it('feeds the Date header of every answer to the clock, errors included', async () => {
    const { api, observed } = setup(
      json(200, order, { Date: DATE }),
      problem(503, 'unavailable', true, { Date: DATE }),
      json(200, order),
    );
    const get = () => api.raw.GET('/orders/{orderId}', { params: { path: { orderId: 'ord_1' } } });
    await get();
    await get();
    await get();
    // The third answer had no Date header: the clock gets null and ignores it.
    expect(observed).toEqual([DATE, DATE, null]);
  });

  it('returns HTTP errors as values, not exceptions', async () => {
    const { api } = setup(problem(404, 'not_found', false));
    const { data, error, response } = await api.raw.GET('/orders/{orderId}', {
      params: { path: { orderId: 'nope' } },
    });
    expect(data).toBeUndefined();
    expect(response.status).toBe(404);
    expect(error).toEqual({
      code: 'not_found',
      title: 'not_found',
      status: 404,
      retryable: false,
      detail: null,
    });
  });

  it('sends the pay POST with path, Idempotency-Key and JSON body', async () => {
    const { api, fake } = setup(json(201, { id: 'pay_1' }));
    await api.raw.POST('/orders/{orderId}/payments', {
      params: { path: { orderId: 'ord_1' }, header: { 'Idempotency-Key': 'key-1' } },
      body: { amountCents: 340 },
    });

    const sent = fake.requests[0];
    expect(sent?.url).toBe('https://api.test/orders/ord_1/payments');
    expect(sent?.method).toBe('POST');
    expect(sent?.headers.get('Idempotency-Key')).toBe('key-1');
    expect(sent?.headers.get('Content-Type')).toBe('application/json');
    expect(await sent?.json()).toEqual({ amountCents: 340 });
  });

  it('rejects with the abort reason when a hanging request is cancelled', async () => {
    const { api } = setup(never());
    const controller = new AbortController();
    const call = api.raw.GET('/config', { signal: controller.signal });
    controller.abort();
    await expect(call).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('reads the global fetch on every call, so one swapped in later is used', async () => {
    // No `fetch` in the config: the client falls back to the global one.
    const api = createApi({
      baseUrl: 'https://api.test',
      candidateId: 'c_test',
      appVersion: '1.2.3',
      getToken: () => null,
    });
    // Swapped AFTER the client exists, as Rozenite does when recording starts.
    const fake = createFakeFetch(json(200, { minAppVersion: '1.0.0', paymentsEnabled: true }));
    vi.stubGlobal('fetch', fake.fetch);
    try {
      const { data } = await api.raw.GET('/config');
      expect(data?.paymentsEnabled).toBe(true);
      expect(fake.requests[0]?.url).toBe('https://api.test/config');
    } finally {
      // Always put the real fetch back, even when an expectation above fails.
      vi.unstubAllGlobals();
    }
  });
});

describe('compile-time checks (fail `pnpm typecheck`, not the test run)', () => {
  it('types the success body from the spec', () => {
    const { api } = setup();
    // Only the type is checked: the call is never made.
    const call = () => api.raw.GET('/orders/{orderId}', { params: { path: { orderId: 'o' } } });
    expectTypeOf(call).returns.resolves.toHaveProperty('data').toEqualTypeOf<Order | undefined>();
  });

  it('refuses a wrong path, a missing path param and a pay POST without Idempotency-Key', () => {
    const { api } = setup();
    // Each line is a compile error; @ts-expect-error makes tsc fail if it ever compiles.
    // Wrapped in a function that is never called, so no request is sent.
    const neverCalled = () => [
      // @ts-expect-error: no such path in the spec (missing the s in /orders).
      api.raw.GET('/order/{orderId}', { params: { path: { orderId: 'o' } } }),
      // @ts-expect-error: orderId is required.
      api.raw.GET('/orders/{orderId}', { params: { path: {} } }),
      api.raw.POST('/orders/{orderId}/payments', {
        // @ts-expect-error: the spec marks Idempotency-Key as required on the pay POST.
        params: { path: { orderId: 'o' } },
        body: { amountCents: 340 },
      }),
      api.raw.POST('/orders/{orderId}/payments', {
        params: { path: { orderId: 'o' }, header: { 'Idempotency-Key': 'k' } },
        // @ts-expect-error: amounts are integer cents (number), never strings.
        body: { amountCents: '3.40' },
      }),
    ];
    expect(typeof neverCalled).toBe('function');
  });
});
