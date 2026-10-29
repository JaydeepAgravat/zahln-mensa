import { describe, expect, it } from 'vitest';
import { createApi } from './client';
import {
  ApiRequestError,
  configQuery,
  dailyTotalsQuery,
  isApiRequestError,
  mensasQuery,
  orderQuery,
  orderReadQuery,
  paymentQuery,
  paymentsQuery,
  queryKeys,
} from './queries';
import { createFakeFetch, json, never, problem } from './testing/fakeFetch';
import { cashierOrder, payerOrder, paymentDetail } from './testing/samples';
import type { PaymentPage } from './types';

function setup(...replies: Parameters<typeof createFakeFetch>) {
  const fake = createFakeFetch(...replies);
  const api = createApi({
    baseUrl: 'https://api.test',
    candidateId: 'c_test',
    appVersion: '1.2.3',
    getToken: () => 'tok',
    fetch: fake.fetch,
    sleep: () => Promise.resolve(),
  });
  return { api, fake };
}

/** What TanStack passes to queryFn: a signal that aborts when the query is cancelled. */
const context = (controller = new AbortController()) => ({ signal: controller.signal });

const emptyPage: PaymentPage = { items: [], nextCursor: null };

describe('queryKeys', () => {
  it('names the resource first, then its id or filters', () => {
    expect(queryKeys.config()).toEqual(['config']);
    expect(queryKeys.mensas()).toEqual(['mensas']);
    expect(queryKeys.order('ord_1')).toEqual(['order', 'ord_1']);
    expect(queryKeys.payment('pay_1')).toEqual(['payment', 'pay_1']);
    expect(queryKeys.payments({ status: 'pending' })).toEqual(['payments', { status: 'pending' }]);
    expect(queryKeys.dailyTotals('2026-10-29')).toEqual(['dailyTotals', '2026-10-29']);
  });
});

describe('query options', () => {
  it('configQuery fetches GET /config', async () => {
    const body = { minAppVersion: '1.0.0', paymentsEnabled: true };
    const { api, fake } = setup(json(200, body));
    const options = configQuery(api);
    expect(options.queryKey).toEqual(['config']);
    expect(await options.queryFn(context())).toEqual(body);
    expect(fake.requests[0]?.url).toBe('https://api.test/config');
  });

  it('mensasQuery fetches GET /mensas', async () => {
    const { api, fake } = setup(json(200, { items: [] }));
    expect(await mensasQuery(api).queryFn(context())).toEqual({ items: [] });
    expect(fake.requests[0]?.url).toBe('https://api.test/mensas');
  });

  it('orderQuery fetches GET /orders/{id} and returns the raw order', async () => {
    const { api, fake } = setup(json(200, cashierOrder));
    const options = orderQuery(api, 'ord_1');
    expect(options.queryKey).toEqual(['order', 'ord_1']);
    expect(await options.queryFn(context())).toEqual(cashierOrder);
    expect(fake.requests[0]?.url).toBe('https://api.test/orders/ord_1');
  });

  it('orderReadQuery shares the order key and maps with select', async () => {
    const { api } = setup(json(200, payerOrder));
    const options = orderReadQuery(api, 'ord_1');
    expect(options.queryKey).toEqual(orderQuery(api, 'ord_1').queryKey);
    const raw = await options.queryFn(context());
    expect(options.select(raw)).toMatchObject({ id: 'ord_1', amountCents: 340, version: 1 });
    expect(options.select(cashierOrder)).toBeNull();
  });

  it('paymentQuery fetches GET /payments/{id}', async () => {
    const { api, fake } = setup(json(200, paymentDetail));
    const options = paymentQuery(api, 'pay_1');
    expect(options.queryKey).toEqual(['payment', 'pay_1']);
    expect(await options.queryFn(context())).toEqual(paymentDetail);
    expect(fake.requests[0]?.url).toBe('https://api.test/payments/pay_1');
  });

  it('paymentsQuery sends every filter the spec allows as query parameters', async () => {
    const { api, fake } = setup(json(200, emptyPage));
    const filters = {
      mensaId: 'm1',
      tillId: 't1',
      status: 'pending',
      from: '2026-10-29T00:00:00+01:00',
      to: '2026-10-30T00:00:00+01:00',
      needsAttention: true,
      q: 'pay_',
      limit: 50,
      cursor: 'c2',
    } as const;
    const options = paymentsQuery(api, filters);
    expect(options.queryKey).toEqual(['payments', filters]);
    await options.queryFn(context());
    const url = new URL(fake.requests[0]?.url ?? '');
    expect(url.pathname).toBe('/payments');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      mensaId: 'm1',
      tillId: 't1',
      status: 'pending',
      from: '2026-10-29T00:00:00+01:00',
      to: '2026-10-30T00:00:00+01:00',
      needsAttention: 'true',
      q: 'pay_',
      limit: '50',
      cursor: 'c2',
    });
  });

  it('paymentsQuery without filters sends no query string', async () => {
    const { api, fake } = setup(json(200, emptyPage));
    await paymentsQuery(api).queryFn(context());
    expect(fake.requests[0]?.url).toBe('https://api.test/payments');
  });

  it('dailyTotalsQuery sends the date', async () => {
    const { api, fake } = setup(json(200, {}));
    const options = dailyTotalsQuery(api, '2026-10-29');
    expect(options.queryKey).toEqual(['dailyTotals', '2026-10-29']);
    await options.queryFn(context());
    expect(fake.requests[0]?.url).toBe('https://api.test/reports/daily-totals?date=2026-10-29');
  });

  it('turns TanStack retries off on every factory: call() already retries', () => {
    const { api } = setup();
    const all = [
      configQuery(api),
      mensasQuery(api),
      orderQuery(api, 'o'),
      orderReadQuery(api, 'o'),
      paymentQuery(api, 'p'),
      paymentsQuery(api),
      dailyTotalsQuery(api, '2026-10-29'),
    ];
    expect(all.every((options) => options.retry === false)).toBe(true);
  });
});

describe('query failures', () => {
  it('retries a GET inside call() before the query sees anything', async () => {
    const { api, fake } = setup(problem(503, 'unavailable', true), json(200, paymentDetail));
    expect(await paymentQuery(api, 'pay_1').queryFn(context())).toEqual(paymentDetail);
    expect(fake.requests).toHaveLength(2);
  });

  it('throws an ApiRequestError that carries the failure', async () => {
    const { api } = setup(problem(404, 'not_found', false));
    const error: unknown = await orderQuery(api, 'nope')
      .queryFn(context())
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiRequestError);
    expect(isApiRequestError(error)).toBe(true);
    expect(isApiRequestError(error) && error.failure).toMatchObject({
      kind: 'http',
      problem: { code: 'not_found', status: 404 },
    });
    expect(isApiRequestError(error) && error.message).toBe('http 404 not_found');
  });

  it('passes the TanStack signal to fetch: cancelling the query aborts the request', async () => {
    const { api, fake } = setup(never());
    const controller = new AbortController();
    const pending = configQuery(api).queryFn(context(controller));
    controller.abort();
    await expect(pending).rejects.toMatchObject({ failure: { kind: 'aborted' } });
    expect(fake.requests[0]?.signal.aborted).toBe(true);
  });

  it('isApiRequestError is false for other errors', () => {
    expect(isApiRequestError(new Error('x'))).toBe(false);
    expect(isApiRequestError({ name: 'ApiRequestError', failure: {} })).toBe(false);
    expect(isApiRequestError(null)).toBe(false);
  });
});
