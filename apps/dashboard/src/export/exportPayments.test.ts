import {
  ApiRequestError,
  createApi,
  isApiRequestError,
  type Payment,
  type PaymentPage,
} from '@mensa/api';
import { createFakeFetch, json, never, problem } from '@mensa/api/testing';
import { describe, expect, it } from 'vitest';
import { EXPORT_PAGE_SIZE, exportPayments, type ExportProgress } from './exportPayments';

// A payment with just an id; the walk never reads the other fields.
const p = (id: string) => ({ id }) as Payment;
const page = (ids: string[], nextCursor: string | null): PaymentPage => ({
  items: ids.map(p),
  nextCursor,
});

function setup(...replies: Parameters<typeof createFakeFetch>) {
  const fake = createFakeFetch(...replies);
  const api = createApi({
    baseUrl: 'https://api.test',
    candidateId: 'c_test',
    appVersion: '1.0.0',
    getToken: () => 'token',
    fetch: fake.fetch,
    // Retries wait for nothing and always the same: the tests stay fast and exact.
    sleep: () => Promise.resolve(),
    random: () => 0.5,
  });
  return { fake, api };
}

const query = (request: Request | undefined) => new URL(request?.url ?? '').searchParams;

describe('exportPayments', () => {
  it('walks three pages by cursor, one request at a time, and keeps the order', async () => {
    const { fake, api } = setup(
      json(200, page(['a', 'b'], 'c1')),
      json(200, page(['c', 'd'], 'c2')),
      json(200, page(['e'], null)),
    );
    const rows = await exportPayments({
      api,
      filters: { q: 'usr_student', limit: 50 },
      signal: new AbortController().signal,
    });
    expect(rows.map((row) => row.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(fake.requests).toHaveLength(3);
    // The search's own filters, the page size raised to 200, the cursor only after page 1.
    expect(query(fake.requests[0]).get('q')).toBe('usr_student');
    expect(query(fake.requests[0]).get('limit')).toBe(String(EXPORT_PAGE_SIZE));
    expect(query(fake.requests[0]).has('cursor')).toBe(false);
    expect(query(fake.requests[1]).get('cursor')).toBe('c1');
    expect(query(fake.requests[2]).get('cursor')).toBe('c2');
    expect(query(fake.requests[2]).get('q')).toBe('usr_student');
  });

  it('ignores a cursor in the filters it was given', async () => {
    const { fake, api } = setup(json(200, page(['a'], null)));
    await exportPayments({
      api,
      filters: { cursor: 'stale' },
      signal: new AbortController().signal,
    });
    expect(query(fake.requests[0]).has('cursor')).toBe(false);
  });

  it('keeps a payment that comes twice once, at its first place', async () => {
    const { api } = setup(json(200, page(['a', 'b'], 'c1')), json(200, page(['b', 'c'], null)));
    const progress: ExportProgress[] = [];
    const rows = await exportPayments({
      api,
      filters: {},
      signal: new AbortController().signal,
      onProgress: (step) => progress.push(step),
    });
    expect(rows.map((row) => row.id)).toEqual(['a', 'b', 'c']);
    // The rows count is distinct payments, so the screen never says more than the file holds.
    expect(progress).toEqual([
      { pages: 1, rows: 2 },
      { pages: 2, rows: 3 },
    ]);
  });

  it('an empty search is one request and no rows', async () => {
    const { fake, api } = setup(json(200, page([], null)));
    const progress: ExportProgress[] = [];
    const rows = await exportPayments({
      api,
      filters: {},
      signal: new AbortController().signal,
      onProgress: (step) => progress.push(step),
    });
    expect(rows).toEqual([]);
    expect(fake.requests).toHaveLength(1);
    expect(progress).toEqual([{ pages: 1, rows: 0 }]);
  });

  it('cancel after page 1: rejects with the abort reason and asks for no further page', async () => {
    const controller = new AbortController();
    const { fake, api } = setup(json(200, page(['a'], 'c1')), json(200, page(['b'], null)));
    const walk = exportPayments({
      api,
      filters: {},
      signal: controller.signal,
      onProgress: () => {
        controller.abort(new Error('user cancelled'));
      },
    });
    await expect(walk).rejects.toThrow('user cancelled');
    expect(fake.requests).toHaveLength(1);
  });

  it('cancel while a page is in flight: that request is aborted too', async () => {
    const controller = new AbortController();
    const { fake, api } = setup(json(200, page(['a'], 'c1')), never());
    const walk = exportPayments({ api, filters: {}, signal: controller.signal });
    // Let page 1 arrive and page 2 start.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fake.requests).toHaveLength(2);
    controller.abort();
    await expect(walk).rejects.toMatchObject({ name: 'AbortError' });
    expect(fake.requests[1]?.signal.aborted).toBe(true);
  });

  it('already cancelled: no request at all', async () => {
    const controller = new AbortController();
    controller.abort();
    const { fake, api } = setup();
    await expect(
      exportPayments({ api, filters: {}, signal: controller.signal }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(fake.requests).toHaveLength(0);
  });

  it('a page that fails after the retries stops the walk with that failure', async () => {
    const { fake, api } = setup(
      json(200, page(['a'], 'c1')),
      problem(503, 'unavailable', true),
      problem(503, 'unavailable', true),
      problem(503, 'unavailable', true),
      json(200, page(['never'], null)),
    );
    const progress: ExportProgress[] = [];
    const error: unknown = await exportPayments({
      api,
      filters: {},
      signal: new AbortController().signal,
      onProgress: (step) => progress.push(step),
    }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiRequestError);
    expect(isApiRequestError(error) && error.failure).toMatchObject({
      kind: 'http',
      problem: { status: 503, code: 'unavailable' },
    });
    // Page 1 once, page 2 three times (the client's safe retries), nothing after.
    expect(fake.requests).toHaveLength(4);
    expect(progress).toEqual([{ pages: 1, rows: 1 }]);
  });

  it('a retry that works carries on: one bad answer does not cost the export', async () => {
    const { fake, api } = setup(
      json(200, page(['a'], 'c1')),
      problem(503, 'unavailable', true),
      json(200, page(['b'], null)),
    );
    const rows = await exportPayments({ api, filters: {}, signal: new AbortController().signal });
    expect(rows.map((row) => row.id)).toEqual(['a', 'b']);
    expect(fake.requests).toHaveLength(3);
  });

  it('a refusal that is not retryable (403) fails at once', async () => {
    const { fake, api } = setup(problem(403, 'forbidden', false));
    await expect(
      exportPayments({ api, filters: {}, signal: new AbortController().signal }),
    ).rejects.toBeInstanceOf(ApiRequestError);
    expect(fake.requests).toHaveLength(1);
  });
});
