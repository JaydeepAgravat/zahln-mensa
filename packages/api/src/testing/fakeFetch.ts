// A scripted fake `fetch` for tests, here and in other packages ('@mensa/api/testing').
//
// Why not a mock server or a mocking library: every test states exactly what the server
// answers, in order, in a few lines, and can read back exactly what was sent. No network,
// no timers, no global patching.
//
// Usage:
//   const fake = createFakeFetch(json(200, order), problem(503, 'unavailable', true));
//   const api = createApi({ ...config, fetch: fake.fetch });
//   ...
//   expect(fake.requests[0]?.headers.get('X-Candidate-Id')).toBe('c_test');

/** One scripted answer: a ready Response, or a function that builds one from the request. */
export type FakeReply = Response | ((request: Request) => Response | Promise<Response>);

/** A fake fetch plus the record of what it received. */
export interface FakeFetch {
  /** Pass this as `fetch` to createApi. */
  fetch: (request: Request) => Promise<Response>;
  /** Every request received, oldest first. */
  readonly requests: Request[];
  /** Adds answers to the end of the queue. */
  push(...replies: FakeReply[]): void;
}

/**
 * Creates a fake fetch that answers each request with the next queued reply.
 * A request with nothing left in the queue fails the test with a clear message.
 */
export function createFakeFetch(...replies: FakeReply[]): FakeFetch {
  const queue = [...replies];
  const requests: Request[] = [];
  return {
    requests,
    push: (...more) => {
      queue.push(...more);
    },
    fetch: async (request) => {
      requests.push(request);
      const reply = queue.shift();
      if (reply === undefined) {
        throw new Error(`fakeFetch: no reply queued for ${request.method} ${request.url}`);
      }
      return typeof reply === 'function' ? reply(request) : reply;
    },
  };
}

/** A JSON answer. Headers are optional; Content-Type is set for you. */
export function json(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

/** A problem+json error answer, shaped like the server's (title = code, no detail). */
export function problem(
  status: number,
  code: string,
  retryable: boolean,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify({ code, title: code, status, retryable, detail: null }), {
    status,
    headers: { 'Content-Type': 'application/problem+json', ...headers },
  });
}

/** A non-JSON answer, e.g. the HTML error page a proxy sends with a 502. */
export function text(status: number, body: string, contentType = 'text/html'): Response {
  return new Response(body, { status, headers: { 'Content-Type': contentType } });
}

/**
 * A request that never gets an answer, like a dead connection. It waits until the
 * request's signal aborts, then rejects with the abort reason, exactly as real fetch does
 * (an AbortError DOMException, or the Error the caller passed to abort(reason)).
 * For timeout tests: without an abort, the promise never settles.
 */
export function never(): FakeReply {
  return (request) =>
    new Promise<Response>((_resolve, reject) => {
      const { signal } = request;
      const fail = () => {
        const reason: unknown = signal.reason;
        reject(
          reason instanceof Error
            ? reason
            : new DOMException('The operation was aborted.', 'AbortError'),
        );
      };
      if (signal.aborted) fail();
      else signal.addEventListener('abort', fail, { once: true });
    });
}

/** A request that fails without any answer, like being offline (fetch rejects with TypeError). */
export function networkError(message = 'Network request failed'): FakeReply {
  return () => Promise.reject(new TypeError(message));
}

/**
 * An answer that arrives after `ms` (a real or fake timer), unless the request is aborted
 * first: then it rejects with the abort reason, like never(). For "answered just in time"
 * and "no timer left behind" tests.
 */
export function delay(ms: number, reply: Response): FakeReply {
  return (request) =>
    new Promise<Response>((resolve, reject) => {
      const { signal } = request;
      const timer = setTimeout(() => {
        signal.removeEventListener('abort', fail);
        resolve(reply);
      }, ms);
      function fail() {
        clearTimeout(timer);
        const reason: unknown = signal.reason;
        reject(
          reason instanceof Error
            ? reason
            : new DOMException('The operation was aborted.', 'AbortError'),
        );
      }
      signal.addEventListener('abort', fail, { once: true });
    });
}
