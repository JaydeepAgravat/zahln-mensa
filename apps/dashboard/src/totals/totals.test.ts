import { ApiRequestError, type DailyTotals } from '@mensa/api';
import { describe, expect, it } from 'vitest';
import { isEmptyDay, shouldAnnounceUpdate, totalsError } from './totals';

const zero = {
  paymentCount: 0,
  grossCents: 0,
  refundedCents: 0,
  netCents: 0,
  pendingCount: 0,
  pendingCents: 0,
};

function day(overrides: Partial<typeof zero> = {}): DailyTotals {
  return { ...zero, ...overrides, date: '2026-10-31', currency: 'EUR', mensas: [] };
}

describe('isEmptyDay', () => {
  it('all zeros is empty', () => {
    expect(isEmptyDay(day())).toBe(true);
  });

  it('a payment, a pending payment or a refund each make the day not empty', () => {
    expect(isEmptyDay(day({ paymentCount: 1, grossCents: 340, netCents: 340 }))).toBe(false);
    expect(isEmptyDay(day({ pendingCount: 1, pendingCents: 340 }))).toBe(false);
    expect(isEmptyDay(day({ refundedCents: 150, netCents: -150 }))).toBe(false);
  });
});

describe('shouldAnnounceUpdate', () => {
  const a = day({ paymentCount: 1 });
  const b = day({ paymentCount: 2 });

  it('not on the first answer', () => {
    expect(shouldAnnounceUpdate(null, { date: '2026-10-31', data: a })).toBe(false);
  });

  it('not when a poll gives back the same object (structural sharing)', () => {
    expect(
      shouldAnnounceUpdate({ date: '2026-10-31', data: a }, { date: '2026-10-31', data: a }),
    ).toBe(false);
  });

  it('when the same day got new numbers', () => {
    expect(
      shouldAnnounceUpdate({ date: '2026-10-31', data: a }, { date: '2026-10-31', data: b }),
    ).toBe(true);
  });

  it('not on a switch to another day', () => {
    expect(
      shouldAnnounceUpdate({ date: '2026-10-31', data: a }, { date: '2026-10-30', data: b }),
    ).toBe(false);
  });
});

describe('totalsError', () => {
  const http = (status: number, code: string) =>
    new ApiRequestError({
      kind: 'http',
      problem: { status, code, title: code, detail: null, retryable: status >= 500 },
    });

  it('403 means no access', () => {
    expect(totalsError(http(403, 'forbidden'))).toEqual({ kind: 'noAccess' });
  });

  it('no answer means offline', () => {
    expect(totalsError(new ApiRequestError({ kind: 'network', cause: null }))).toEqual({
      kind: 'offline',
    });
    expect(totalsError(new ApiRequestError({ kind: 'timeout' }))).toEqual({ kind: 'offline' });
  });

  it('any other answer names its code', () => {
    expect(totalsError(http(400, 'invalid_request'))).toEqual({
      kind: 'problem',
      code: 'invalid_request',
    });
    expect(totalsError(http(503, 'unavailable'))).toEqual({ kind: 'problem', code: 'unavailable' });
  });

  it('something that is not an API error', () => {
    expect(totalsError(new Error('boom'))).toEqual({ kind: 'problem', code: 'unknown' });
  });
});
