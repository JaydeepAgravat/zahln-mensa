import { payProblemToEvent } from '@mensa/domain';
import { describe, expect, it } from 'vitest';
import { createApi } from './client';
import {
  describeFailure,
  failureFromResponse,
  failureFromThrown,
  isReplayed,
  parseProblem,
  toProblem,
  type ApiFailure,
} from './errors';
import { createFakeFetch, json, networkError, never, problem, text } from './testing/fakeFetch';

/** A client on a fake fetch, to see what openapi-fetch really hands us. */
function apiWith(...replies: Parameters<typeof createFakeFetch>) {
  const fake = createFakeFetch(...replies);
  return createApi({
    baseUrl: 'https://api.test',
    candidateId: 'c_test',
    appVersion: '1.0.0',
    getToken: () => 'tok',
    fetch: fake.fetch,
  }).raw;
}

/** GET /config through the client; returns the failure or null on success. */
async function getConfigFailure(api: ReturnType<typeof apiWith>): Promise<ApiFailure | null> {
  try {
    const { error, response } = await api.GET('/config');
    return error === undefined && response.ok ? null : failureFromResponse(response, error);
  } catch (thrown) {
    return failureFromThrown(thrown);
  }
}

describe('parseProblem', () => {
  it('reads a problem+json body as the server sent it', () => {
    const body = {
      code: 'order_expired',
      title: 'Order expired',
      status: 409,
      retryable: false,
      detail: 'The order expired at 10:15.',
    };
    expect(parseProblem(409, body)).toEqual(body);
  });

  it('turns a null detail into null and a missing title into the code', () => {
    expect(parseProblem(503, { code: 'payments_disabled', status: 503, retryable: false })).toEqual(
      {
        code: 'payments_disabled',
        title: 'payments_disabled',
        status: 503,
        retryable: false,
        detail: null,
      },
    );
  });

  it.each([
    [502, '<html><body>Bad Gateway</body></html>', 'connection_dropped'],
    [503, '', 'unavailable'],
    [503, undefined, 'unavailable'],
    [504, 'Gateway Timeout', 'timeout'],
  ])('builds a retryable problem for %i with a non-problem body', (status, body, code) => {
    expect(parseProblem(status, body)).toEqual({
      code,
      title: code,
      status,
      retryable: true,
      detail: null,
    });
  });

  it('names an unknown status http_<status>, not retryable below 500', () => {
    expect(parseProblem(418, 'I am a teapot')).toMatchObject({
      code: 'http_418',
      retryable: false,
    });
  });

  it('names an unknown 5xx http_<status>, retryable', () => {
    expect(parseProblem(500, undefined)).toMatchObject({ code: 'http_500', retryable: true });
  });

  it('ignores JSON that is not a problem (no string code)', () => {
    expect(parseProblem(502, { message: 'upstream error' })).toMatchObject({
      code: 'connection_dropped',
    });
  });
});

describe('failureFromThrown', () => {
  it('reads a TypeError from fetch as a network failure', () => {
    const cause = new TypeError('Network request failed');
    expect(failureFromThrown(cause)).toEqual({ kind: 'network', cause });
  });

  it('reads an AbortError as aborted, DOMException or plain Error alike', () => {
    expect(failureFromThrown(new DOMException('aborted', 'AbortError'))).toEqual({
      kind: 'aborted',
    });
    const rnStyle = Object.assign(new Error('Aborted'), { name: 'AbortError' });
    expect(failureFromThrown(rnStyle)).toEqual({ kind: 'aborted' });
  });

  it('reads a TimeoutError (AbortSignal.timeout) as timeout', () => {
    expect(failureFromThrown(new DOMException('timed out', 'TimeoutError'))).toEqual({
      kind: 'timeout',
    });
  });

  it('reads anything else, even a non-Error, as network', () => {
    expect(failureFromThrown('boom')).toEqual({ kind: 'network', cause: 'boom' });
  });
});

describe('through the client', () => {
  it('a problem+json answer', async () => {
    const failure = await getConfigFailure(apiWith(problem(503, 'unavailable', true)));
    expect(failure).toEqual({
      kind: 'http',
      problem: {
        code: 'unavailable',
        title: 'unavailable',
        status: 503,
        retryable: true,
        detail: null,
      },
    });
  });

  it('an HTML 502 page from a proxy', async () => {
    const failure = await getConfigFailure(apiWith(text(502, '<h1>502 Bad Gateway</h1>')));
    expect(failure).toMatchObject({ kind: 'http', problem: { code: 'connection_dropped' } });
  });

  it('a 503 with an empty body', async () => {
    const failure = await getConfigFailure(apiWith(new Response(null, { status: 503 })));
    expect(failure).toMatchObject({ kind: 'http', problem: { code: 'unavailable' } });
  });

  it('no answer at all', async () => {
    const failure = await getConfigFailure(apiWith(networkError()));
    expect(failure).toMatchObject({ kind: 'network' });
  });

  it('a cancelled request', async () => {
    const api = apiWith(never());
    const controller = new AbortController();
    const pending = api.GET('/config', { signal: controller.signal });
    controller.abort();
    const failure = await pending.then(
      () => null,
      (thrown: unknown) => failureFromThrown(thrown),
    );
    expect(failure).toEqual({ kind: 'aborted' });
  });

  it('success is not a failure', async () => {
    const failure = await getConfigFailure(
      apiWith(json(200, { minAppVersion: '1.0.0', paymentsEnabled: true })),
    );
    expect(failure).toBeNull();
  });
});

describe('toProblem', () => {
  it.each<[string, ApiFailure, { code: string; status: number; retryable: boolean }]>([
    [
      'http',
      {
        kind: 'http',
        problem: { code: 'order_expired', title: 'x', status: 409, retryable: false, detail: null },
      },
      { code: 'order_expired', status: 409, retryable: false },
    ],
    [
      'network',
      { kind: 'network', cause: new TypeError('x') },
      { code: 'connection_dropped', status: 0, retryable: true },
    ],
    ['timeout', { kind: 'timeout' }, { code: 'timeout', status: 0, retryable: true }],
    ['aborted', { kind: 'aborted' }, { code: 'aborted', status: 0, retryable: true }],
  ])('maps %s', (_name, failure, expected) => {
    expect(toProblem(failure)).toEqual(expected);
  });

  it('feeds the pay reducer: no answer means LOST (check, replay the same key)', () => {
    const lost = { type: 'LOST', nowMs: 1 };
    expect(payProblemToEvent(toProblem({ kind: 'network', cause: null }), 1)).toEqual(lost);
    expect(payProblemToEvent(toProblem({ kind: 'timeout' }), 1)).toEqual(lost);
    expect(payProblemToEvent(toProblem({ kind: 'aborted' }), 1)).toEqual(lost);
  });

  it('feeds the pay reducer: a refusal stays a refusal', () => {
    const failure: ApiFailure = {
      kind: 'http',
      problem: parseProblem(409, { code: 'order_expired', status: 409, retryable: false }),
    };
    expect(payProblemToEvent(toProblem(failure), 1)).toEqual({
      type: 'REJECTED',
      code: 'order_expired',
      rawCode: 'order_expired',
    });
  });
});

describe('isReplayed', () => {
  it.each([
    ['true', true],
    ['True', true],
    ['false', false],
  ])('Idempotent-Replayed: %s → %s', (value, expected) => {
    expect(isReplayed(json(201, {}, { 'Idempotent-Replayed': value }))).toBe(expected);
  });

  it('is false when the header is missing', () => {
    expect(isReplayed(json(201, {}))).toBe(false);
  });
});

describe('describeFailure', () => {
  it.each<[ApiFailure, string]>([
    [{ kind: 'http', problem: parseProblem(503, undefined) }, 'http 503 unavailable (retryable)'],
    [{ kind: 'http', problem: parseProblem(404, { code: 'not_found' }) }, 'http 404 not_found'],
    [{ kind: 'network', cause: new TypeError('x') }, 'network: TypeError'],
    [{ kind: 'timeout' }, 'timeout'],
    [{ kind: 'aborted' }, 'aborted'],
  ])('%j → %s', (failure, expected) => {
    expect(describeFailure(failure)).toBe(expected);
  });
});
