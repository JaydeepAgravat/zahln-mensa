import type { ApiFailure } from '@mensa/api';
import { describe, expect, it } from 'vitest';
import { describeSignInFailure } from './signInError';

const http = (status: number, code: string): ApiFailure => ({
  kind: 'http',
  problem: { code, status, retryable: status >= 500, title: code, detail: null },
});

describe('describeSignInFailure', () => {
  it.each<[string, ApiFailure, ReturnType<typeof describeSignInFailure>]>([
    ['wrong password', http(401, 'invalid_credentials'), { kind: 'wrongCredentials' }],
    [
      'no connection',
      { kind: 'network', cause: new TypeError('Network request failed') },
      { kind: 'offline' },
    ],
    ['no answer in time', { kind: 'timeout' }, { kind: 'offline' }],
    ['cancelled', { kind: 'aborted' }, { kind: 'offline' }],
    ['server problem', http(503, 'unavailable'), { kind: 'problem', code: 'unavailable' }],
    ['bad request', http(422, 'invalid_request'), { kind: 'problem', code: 'invalid_request' }],
  ])('%s', (_, failure, expected) => {
    expect(describeSignInFailure(failure)).toEqual(expected);
  });
});
