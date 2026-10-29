// Public API of @mensa/api. Apps import from '@mensa/api' only, never from a file inside src.
// Test helpers (fake fetch) live under '@mensa/api/testing' so app bundles never include them.
export type * from './types';
export {
  ACCEPT,
  createApi,
  shareInFlight,
  standardHeaders,
  type Api,
  type ApiConfig,
  type FetchFn,
} from './client';
export {
  describeFailure,
  failureFromResponse,
  failureFromThrown,
  isReplayed,
  parseProblem,
  toProblem,
  type ApiFailure,
} from './errors';
export {
  backoffMs,
  pollDelayMs,
  sleep,
  type BackoffOptions,
  type Random,
  type Sleep,
} from './backoff';
export {
  DEFAULT_TIMEOUT_MS,
  SAFE_ATTEMPTS,
  isRetryable,
  isSessionExpired,
  type ApiResult,
  type CallOptions,
  type RawResult,
} from './call';
export { toOrderRead, toPaymentDetail, toPaymentRead, toRefundRead } from './mappers';
export { PAY_TIMEOUT_MS, createOrder, login, payOrder, requestRefund } from './endpoints';
export {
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
  type ApiQueryOptions,
} from './queries';
