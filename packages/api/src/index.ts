// Public API of @mensa/api. Apps import from '@mensa/api' only, never from a file inside src.
// Test helpers (fake fetch) live under '@mensa/api/testing' so app bundles never include them.
export type * from './types';
export {
  ACCEPT,
  createApi,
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
