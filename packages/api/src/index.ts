// Public API of @mensa/api. Apps import from '@mensa/api' only, never from a file inside src.
// Test helpers (fake fetch) live under '@mensa/api/testing' and the dev-only fault switch under
// '@mensa/api/faults', so app bundles never include them. The session store is production code
// every app needs, so it is exported here with the rest.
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
export {
  createSessionApi,
  type BaseApiConfig,
  type SessionOptions,
} from './session/createSessionApi';
export { memoryCredentials, type CredentialStore } from './session/credentials';
export { describeSignInFailure, type SignInError } from './session/signInError';
export {
  createSessionStore,
  isAuthRejected,
  type SessionState,
  type SessionStore,
  type SessionStoreDeps,
  type SignInResult,
} from './session/store';
