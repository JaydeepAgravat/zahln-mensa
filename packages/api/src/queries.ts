// TanStack Query options for every GET, shared by the student app, the till and the dashboard.
//
// A "query options" object is everything useQuery needs to know about one piece of server
// data: its cache key (`queryKey`) and how to fetch it (`queryFn`). Building them here once
// means all three apps cache the same data under the same keys, fetch it the same way
// (time limit, retries, cancel), and invalidating ['order', id] after a payment works everywhere.
//
// No dependency on @tanstack/*: these are plain objects whose shape matches what useQuery
// accepts. TypeScript checks them structurally at the app's useQuery call, and infers the
// data type from queryFn (and from `select`, when present). The apps pin
// @tanstack/react-query themselves; this package works with any v5.
//
// Usage: const { data } = useQuery(orderReadQuery(api, orderId));
//        useQuery({ ...paymentQuery(api, id), refetchInterval: 2000 });  // timing is the app's choice

import type { Api } from './client';
import type { ApiResult } from './call';
import { describeFailure, type ApiFailure } from './errors';
import { toOrderRead } from './mappers';
import type {
  AppConfig,
  DailyTotals,
  MensaList,
  Order,
  PaymentDetail,
  PaymentFilters,
  PaymentPage,
} from './types';

/** Cache keys, one function per resource. The first element names the resource. */
export const queryKeys = {
  config: () => ['config'] as const,
  mensas: () => ['mensas'] as const,
  order: (orderId: string) => ['order', orderId] as const,
  payment: (paymentId: string) => ['payment', paymentId] as const,
  payments: (filters: PaymentFilters) => ['payments', filters] as const,
  dailyTotals: (date: string) => ['dailyTotals', date] as const,
};

/** What useQuery receives from us. Apps spread it and add staleTime, refetchInterval ... */
export interface ApiQueryOptions<TData, TKey extends readonly unknown[]> {
  queryKey: TKey;
  /** TanStack passes a signal that aborts when the query is cancelled or no longer used. */
  queryFn: (context: { signal: AbortSignal }) => Promise<TData>;
  /** Off: `api.call` already retries GETs with backoff. Two retry layers would multiply. */
  retry: false;
}

/**
 * The error a queryFn throws. TanStack Query only sees failure through a rejected promise,
 * so this Error subclass is just the envelope; the content is the plain-data ApiFailure,
 * which screens read via `error.failure` (and toProblem for the reducers).
 */
export class ApiRequestError extends Error {
  readonly failure: ApiFailure;

  constructor(failure: ApiFailure) {
    super(describeFailure(failure));
    this.name = 'ApiRequestError';
    this.failure = failure;
  }
}

/**
 * True for an ApiRequestError. Checks the name and the field rather than `instanceof`,
 * which can fail when two copies of this package end up in one bundle.
 */
export function isApiRequestError(error: unknown): error is ApiRequestError {
  return error instanceof Error && error.name === 'ApiRequestError' && 'failure' in error;
}

/** Unwraps an ApiResult for TanStack: the data, or a thrown ApiRequestError. */
async function dataOrThrow<T>(pending: Promise<ApiResult<T>>): Promise<T> {
  const result = await pending;
  if (result.ok) return result.data;
  throw new ApiRequestError(result.failure);
}

/** GET /config: minimum app version and the payments kill switch. */
export function configQuery(
  api: Api,
): ApiQueryOptions<AppConfig, ReturnType<typeof queryKeys.config>> {
  return {
    queryKey: queryKeys.config(),
    queryFn: ({ signal }) =>
      dataOrThrow(api.call((s) => api.raw.GET('/config', { signal: s }), { safe: true, signal })),
    retry: false,
  };
}

/** GET /mensas: every mensa with its tills and menu (the till's menu screen). */
export function mensasQuery(
  api: Api,
): ApiQueryOptions<MensaList, ReturnType<typeof queryKeys.mensas>> {
  return {
    queryKey: queryKeys.mensas(),
    queryFn: ({ signal }) =>
      dataOrThrow(api.call((s) => api.raw.GET('/mensas', { signal: s }), { safe: true, signal })),
    retry: false,
  };
}

/** GET /orders/{orderId} as the server sends it (the till needs items and qrPayload). */
export function orderQuery(
  api: Api,
  orderId: string,
): ApiQueryOptions<Order, ReturnType<typeof queryKeys.order>> {
  return {
    queryKey: queryKeys.order(orderId),
    queryFn: ({ signal }) =>
      dataOrThrow(
        api.call(
          (s) => api.raw.GET('/orders/{orderId}', { params: { path: { orderId } }, signal: s }),
          { safe: true, signal },
        ),
      ),
    retry: false,
  };
}

/**
 * The same order as the pay flow reads it: OrderRead, or null when this account has no price
 * for it (see toOrderRead). Same key as orderQuery: TanStack caches the raw order once and
 * runs `select` per screen, so both views stay in step.
 */
export function orderReadQuery(api: Api, orderId: string) {
  return { ...orderQuery(api, orderId), select: toOrderRead };
}

/** GET /payments/{paymentId}: the payment with its refunds and history. */
export function paymentQuery(
  api: Api,
  paymentId: string,
): ApiQueryOptions<PaymentDetail, ReturnType<typeof queryKeys.payment>> {
  return {
    queryKey: queryKeys.payment(paymentId),
    queryFn: ({ signal }) =>
      dataOrThrow(
        api.call(
          (s) =>
            api.raw.GET('/payments/{paymentId}', { params: { path: { paymentId } }, signal: s }),
          { safe: true, signal },
        ),
      ),
    retry: false,
  };
}

/**
 * GET /payments with any of the spec's filters (mensaId, tillId, status, from, to,
 * needsAttention, q, limit, cursor). One page; pass `cursor: page.nextCursor` for the next.
 * The filters are part of the key, so each filter combination is cached apart.
 */
export function paymentsQuery(
  api: Api,
  filters: PaymentFilters = {},
): ApiQueryOptions<PaymentPage, ReturnType<typeof queryKeys.payments>> {
  return {
    queryKey: queryKeys.payments(filters),
    queryFn: ({ signal }) =>
      dataOrThrow(
        api.call((s) => api.raw.GET('/payments', { params: { query: filters }, signal: s }), {
          safe: true,
          signal,
        }),
      ),
    retry: false,
  };
}

/**
 * GET /reports/daily-totals for one day, `YYYY-MM-DD` in Europe/Berlin. The date is required
 * here (the server would default to "today"): a key without the date would show yesterday's
 * cached totals after midnight.
 */
export function dailyTotalsQuery(
  api: Api,
  date: string,
): ApiQueryOptions<DailyTotals, ReturnType<typeof queryKeys.dailyTotals>> {
  return {
    queryKey: queryKeys.dailyTotals(date),
    queryFn: ({ signal }) =>
      dataOrThrow(
        api.call(
          (s) => api.raw.GET('/reports/daily-totals', { params: { query: { date } }, signal: s }),
          { safe: true, signal },
        ),
      ),
    retry: false,
  };
}
