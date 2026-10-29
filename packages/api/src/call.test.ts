import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import { createApi } from './client';
import { isRetryable, type ApiResult } from './call';
import { failureFromThrown } from './errors';
import {
  createFakeFetch,
  delay,
  json,
  never,
  networkError,
  problem,
  text,
} from './testing/fakeFetch';
import type { AppConfig, Order } from './types';

const config: AppConfig = { minAppVersion: '1.0.0', paymentsEnabled: true };

/** A client on a fake fetch whose retries wait no real time; `waits` records each wait. */
function setup(...replies: Parameters<typeof createFakeFetch>) {
  const fake = createFakeFetch(...replies);
  const waits: number[] = [];
  const api = createApi({
    baseUrl: 'https://api.test',
    candidateId: 'c_test',
    appVersion: '1.2.3',
    getToken: () => null,
    fetch: fake.fetch,
    // random 0.5 → each wait is half its ceiling: 250, 500, 1000 ...
    random: () => 0.5,
    sleep: (ms) => {
      waits.push(ms);
      return Promise.resolve();
    },
  });
  const getConfig = (options: Parameters<typeof api.call>[1] = {}) =>
    api.call((signal) => api.raw.GET('/config', { signal }), options);
  return { api, fake, waits, getConfig };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('api.call: answers', () => {
  it('returns the body, the response and replayed: false for a 2xx', async () => {
    const { getConfig } = setup(json(200, config));
    const result = await getConfig();
    expect(result).toMatchObject({ ok: true, data: config, replayed: false });
    expect(result.ok && result.response.status).toBe(200);
  });

  it('reports replayed: true when the server sends Idempotent-Replayed', async () => {
    const { getConfig } = setup(json(200, config, { 'Idempotent-Replayed': 'true' }));
    expect(await getConfig()).toMatchObject({ ok: true, replayed: true });
  });

  it('returns an error answer as an http failure with the problem', async () => {
    const { getConfig } = setup(problem(404, 'not_found', false));
    expect(await getConfig()).toEqual({
      ok: false,
      failure: {
        kind: 'http',
        problem: {
          code: 'not_found',
          status: 404,
          retryable: false,
          title: 'not_found',
          detail: null,
        },
      },
    });
  });

  it('reads an error answer with an empty body by its status (503 → unavailable)', async () => {
    const { getConfig } = setup(new Response(null, { status: 503 }));
    expect(await getConfig()).toMatchObject({
      ok: false,
      failure: { kind: 'http', problem: { code: 'unavailable', retryable: true } },
    });
  });
});

describe('api.call: retries', () => {
  it('sends once and does not retry when the call is not marked safe', async () => {
    const { getConfig, fake, waits } = setup(problem(503, 'unavailable', true));
    expect(await getConfig()).toMatchObject({ ok: false });
    expect(fake.requests).toHaveLength(1);
    expect(waits).toEqual([]);
  });

  it('retries a safe call after a retryable answer and returns the success', async () => {
    const { getConfig, fake, waits } = setup(problem(503, 'unavailable', true), json(200, config));
    expect(await getConfig({ safe: true })).toMatchObject({ ok: true, data: config });
    expect(fake.requests).toHaveLength(2);
    expect(waits).toEqual([250]);
  });

  it('gives up after 3 attempts and returns the last failure', async () => {
    const { getConfig, fake, waits } = setup(
      problem(503, 'unavailable', true),
      text(502, '<html>Bad gateway</html>'),
      problem(504, 'timeout', true),
    );
    expect(await getConfig({ safe: true })).toMatchObject({
      ok: false,
      failure: { kind: 'http', problem: { code: 'timeout' } },
    });
    expect(fake.requests).toHaveLength(3);
    // Waits grow: half of 500, half of 1000 (random is 0.5 here).
    expect(waits).toEqual([250, 500]);
  });

  it('retries network errors', async () => {
    const { getConfig, fake } = setup(networkError(), json(200, config));
    expect(await getConfig({ safe: true })).toMatchObject({ ok: true });
    expect(fake.requests).toHaveLength(2);
  });

  it('does not retry an answer that is not retryable (404), even when safe', async () => {
    const { getConfig, fake } = setup(problem(404, 'not_found', false));
    await getConfig({ safe: true });
    expect(fake.requests).toHaveLength(1);
  });

  it('believes a 503 that says retryable: false (payments_disabled)', async () => {
    const { getConfig, fake } = setup(problem(503, 'payments_disabled', false));
    await getConfig({ safe: true });
    expect(fake.requests).toHaveLength(1);
  });

  it('lets the caller set the number of attempts', async () => {
    const { getConfig, fake } = setup(
      networkError(),
      networkError(),
      networkError(),
      networkError(),
      networkError(),
    );
    await getConfig({ attempts: 5 });
    expect(fake.requests).toHaveLength(5);
  });

  it('isRetryable: network and timeout yes, aborted no, http by its problem', () => {
    expect(isRetryable({ kind: 'network', cause: null })).toBe(true);
    expect(isRetryable({ kind: 'timeout' })).toBe(true);
    expect(isRetryable({ kind: 'aborted' })).toBe(false);
    const http = (retryable: boolean) =>
      ({
        kind: 'http',
        problem: { code: 'x', status: 500, retryable, title: 'x', detail: null },
      }) as const;
    expect(isRetryable(http(true))).toBe(true);
    expect(isRetryable(http(false))).toBe(false);
  });
});

describe('api.call: time limit and cancel', () => {
  it('ends as timeout when no answer comes within 8 s', async () => {
    vi.useFakeTimers();
    const { getConfig } = setup(never());
    const pending = getConfig();
    await vi.advanceTimersByTimeAsync(8000);
    expect(await pending).toEqual({ ok: false, failure: { kind: 'timeout' } });
  });

  it('uses the time limit the caller passes (20 s for the pay POST)', async () => {
    vi.useFakeTimers();
    const { getConfig } = setup(never());
    let settled = false;
    const pending = getConfig({ timeoutMs: 20_000 }).finally(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(19_999);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await pending).toEqual({ ok: false, failure: { kind: 'timeout' } });
  });

  it('gives each retry its own fresh time limit', async () => {
    vi.useFakeTimers();
    const { getConfig, fake } = setup(never(), json(200, config));
    const pending = getConfig({ safe: true });
    await vi.advanceTimersByTimeAsync(8000);
    expect(await pending).toMatchObject({ ok: true });
    expect(fake.requests).toHaveLength(2);
  });

  it('aborts fetch with an Error named TimeoutError, which failureFromThrown also reads as timeout', async () => {
    vi.useFakeTimers();
    const { api } = setup(never());
    let thrown: unknown;
    const pending = api.call(async (signal) => {
      try {
        return await api.raw.GET('/config', { signal });
      } catch (error) {
        thrown = error;
        throw error;
      }
    });
    await vi.advanceTimersByTimeAsync(8000);
    await pending;
    expect(thrown).toBeInstanceOf(Error);
    expect(thrown).toMatchObject({ name: 'TimeoutError' });
    expect(failureFromThrown(thrown)).toEqual({ kind: 'timeout' });
  });

  it('leaves no timer behind after an answer', async () => {
    vi.useFakeTimers();
    const { getConfig } = setup(delay(100, json(200, config)));
    const pending = getConfig();
    await vi.advanceTimersByTimeAsync(100);
    expect(await pending).toMatchObject({ ok: true });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('leaves no timer behind after a timeout', async () => {
    vi.useFakeTimers();
    const { getConfig } = setup(never());
    const pending = getConfig();
    await vi.advanceTimersByTimeAsync(8000);
    await pending;
    expect(vi.getTimerCount()).toBe(0);
  });

  it('ends as aborted, without retry, when the caller cancels', async () => {
    const { getConfig, fake } = setup(never());
    const controller = new AbortController();
    const pending = getConfig({ safe: true, signal: controller.signal });
    controller.abort();
    expect(await pending).toEqual({ ok: false, failure: { kind: 'aborted' } });
    expect(fake.requests).toHaveLength(1);
  });

  it('sends nothing when the caller signal is already aborted', async () => {
    const { getConfig, fake } = setup();
    expect(await getConfig({ signal: AbortSignal.abort() })).toEqual({
      ok: false,
      failure: { kind: 'aborted' },
    });
    expect(fake.requests).toHaveLength(0);
  });

  it('stops retrying when the caller cancels during the wait', async () => {
    const controller = new AbortController();
    const fake = createFakeFetch(problem(503, 'unavailable', true), json(200, config));
    const api = createApi({
      baseUrl: 'https://api.test',
      candidateId: 'c_test',
      appVersion: '1.2.3',
      getToken: () => null,
      fetch: fake.fetch,
      // The user leaves the screen while we wait for the retry.
      sleep: () => {
        controller.abort();
        return Promise.resolve();
      },
    });
    const result = await api.call((signal) => api.raw.GET('/config', { signal }), {
      safe: true,
      signal: controller.signal,
    });
    expect(result).toEqual({ ok: false, failure: { kind: 'aborted' } });
    expect(fake.requests).toHaveLength(1);
  });
});

describe('api.call: types (checked by `pnpm typecheck`)', () => {
  it('takes the body type from the spec, with no type argument', () => {
    const { api } = setup();
    const getOrder = () =>
      api.call((signal) =>
        api.raw.GET('/orders/{orderId}', { params: { path: { orderId: 'o' } }, signal }),
      );
    expectTypeOf(getOrder).returns.resolves.toEqualTypeOf<ApiResult<Order>>();
  });
});
