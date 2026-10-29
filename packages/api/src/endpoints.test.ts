import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApi } from './client';
import { createOrder, login, payOrder, requestRefund } from './endpoints';
import { createFakeFetch, json, never, problem } from './testing/fakeFetch';
import { payerOrder, payment, refund, session } from './testing/samples';

function setup(...replies: Parameters<typeof createFakeFetch>) {
  const fake = createFakeFetch(...replies);
  const api = createApi({
    baseUrl: 'https://api.test',
    candidateId: 'c_test',
    appVersion: '1.2.3',
    getToken: () => null,
    fetch: fake.fetch,
    sleep: () => Promise.resolve(),
  });
  return { api, fake };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('login', () => {
  it('posts the credentials and returns the session', async () => {
    const { api, fake } = setup(json(201, session));
    const result = await login(api, { username: 'student', password: 'pw' });
    expect(result).toMatchObject({ ok: true, data: session });
    expect(fake.requests[0]?.url).toBe('https://api.test/sessions');
    expect(await fake.requests[0]?.json()).toEqual({ username: 'student', password: 'pw' });
  });

  it('returns invalid_credentials as a failure without retrying', async () => {
    const { api, fake } = setup(problem(401, 'invalid_credentials', false));
    expect(await login(api, { username: 'student', password: 'wrong' })).toMatchObject({
      ok: false,
      failure: { problem: { code: 'invalid_credentials' } },
    });
    expect(fake.requests).toHaveLength(1);
  });
});

describe('createOrder', () => {
  it('sends the key and retries a lost answer with the same key', async () => {
    const { api, fake } = setup(
      problem(504, 'timeout', true),
      json(201, payerOrder, { 'Idempotent-Replayed': 'true' }),
    );
    const result = await createOrder(api, {
      idempotencyKey: 'key-o1',
      body: { items: [{ itemId: 'i1', quantity: 1 }] },
    });
    expect(result).toMatchObject({ ok: true, replayed: true });
    expect(fake.requests.map((r) => r.headers.get('Idempotency-Key'))).toEqual([
      'key-o1',
      'key-o1',
    ]);
  });
});

describe('payOrder', () => {
  it('posts the amount with the key to the order', async () => {
    const { api, fake } = setup(json(201, { ...payment, status: 'pending' }));
    const result = await payOrder(api, {
      orderId: 'ord_1',
      idempotencyKey: 'key-p1',
      body: { amountCents: 340 },
    });
    expect(result).toMatchObject({ ok: true, data: { id: 'pay_1', status: 'pending' } });
    const sent = fake.requests[0];
    expect(sent?.url).toBe('https://api.test/orders/ord_1/payments');
    expect(sent?.headers.get('Idempotency-Key')).toBe('key-p1');
    expect(await sent?.json()).toEqual({ amountCents: 340 });
  });

  it('does not retry: the pay reducer counts attempts', async () => {
    const { api, fake } = setup(problem(503, 'unavailable', true));
    await payOrder(api, { orderId: 'ord_1', idempotencyKey: 'k', body: { amountCents: 340 } });
    expect(fake.requests).toHaveLength(1);
  });

  it('waits 20 s, not 8 s, before calling the answer lost', async () => {
    vi.useFakeTimers();
    const { api } = setup(never());
    let settled = false;
    const pending = payOrder(api, {
      orderId: 'ord_1',
      idempotencyKey: 'k',
      body: { amountCents: 340 },
    }).finally(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(8000);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(12_000);
    expect(await pending).toEqual({ ok: false, failure: { kind: 'timeout' } });
  });

  it('refuses a missing key at compile time', () => {
    const { api } = setup();
    const neverCalled = () =>
      // @ts-expect-error: idempotencyKey is required and must be a string.
      payOrder(api, { orderId: 'ord_1', body: { amountCents: 340 } });
    const nullKey = () =>
      // @ts-expect-error: null is not a key (the raw spec type would allow it).
      payOrder(api, { orderId: 'ord_1', idempotencyKey: null, body: { amountCents: 340 } });
    expect([typeof neverCalled, typeof nullKey]).toEqual(['function', 'function']);
  });
});

describe('requestRefund', () => {
  it('posts the refund with the key and does not retry', async () => {
    const { api, fake } = setup(problem(502, 'connection_dropped', true));
    const result = await requestRefund(api, {
      paymentId: 'pay_1',
      idempotencyKey: 'key-r1',
      body: { amountCents: 100, reason: null },
    });
    expect(result).toMatchObject({
      ok: false,
      failure: { problem: { code: 'connection_dropped' } },
    });
    expect(fake.requests).toHaveLength(1);
    expect(fake.requests[0]?.url).toBe('https://api.test/payments/pay_1/refunds');
    expect(fake.requests[0]?.headers.get('Idempotency-Key')).toBe('key-r1');
  });

  it('returns the refund on 201', async () => {
    const { api } = setup(json(201, refund));
    expect(
      await requestRefund(api, {
        paymentId: 'pay_1',
        idempotencyKey: 'key-r1',
        body: { amountCents: 100 },
      }),
    ).toMatchObject({ ok: true, data: refund });
  });
});
