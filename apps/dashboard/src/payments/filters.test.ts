import { describe, expect, it } from 'vitest';
import {
  EMPTY_FILTERS,
  filtersFromParams,
  hasFilters,
  paramsFromFilters,
  toPaymentFilters,
  validateFilters,
  type SearchFilters,
} from './filters';

const filters = (overrides: Partial<SearchFilters>): SearchFilters => ({
  ...EMPTY_FILTERS,
  ...overrides,
});

describe('filtersFromParams', () => {
  it('reads every filter', () => {
    const params = new URLSearchParams(
      'q=usr_student&status=declined&mensaId=mensa_nord&tillId=till_nord_1&from=2026-10-28&to=2026-10-29',
    );
    expect(filtersFromParams(params)).toEqual({
      q: 'usr_student',
      status: 'declined',
      mensaId: 'mensa_nord',
      tillId: 'till_nord_1',
      from: '2026-10-28',
      to: '2026-10-29',
    });
  });

  it('is empty for an empty URL', () => {
    expect(filtersFromParams(new URLSearchParams())).toEqual(EMPTY_FILTERS);
  });

  it('ignores an unknown status and dates that are not real dates', () => {
    const params = new URLSearchParams('status=lost&from=2026-02-30&to=28.10.2026');
    expect(filtersFromParams(params)).toEqual(EMPTY_FILTERS);
  });

  it('drops a till without a mensa', () => {
    expect(filtersFromParams(new URLSearchParams('tillId=till_nord_1')).tillId).toBe('');
  });

  it('trims the text', () => {
    expect(filtersFromParams(new URLSearchParams('q=%20pay_1%20')).q).toBe('pay_1');
  });
});

describe('paramsFromFilters', () => {
  it('omits empty values', () => {
    const params = paramsFromFilters(filters({ q: 'pay_1', status: 'pending' }));
    expect(params.toString()).toBe('q=pay_1&status=pending');
  });

  it('is empty for no filters', () => {
    expect(paramsFromFilters(EMPTY_FILTERS).toString()).toBe('');
  });

  it('round-trips with filtersFromParams', () => {
    const search = filters({ q: 'usr_student', mensaId: 'm', tillId: 't', from: '2026-10-01' });
    expect(filtersFromParams(paramsFromFilters(search))).toEqual(search);
  });
});

describe('hasFilters', () => {
  it('is false for an empty search, also with blanks in the text', () => {
    expect(hasFilters(EMPTY_FILTERS)).toBe(false);
    expect(hasFilters(filters({ q: '   ' }))).toBe(false);
  });

  it('is true as soon as one filter is set', () => {
    expect(hasFilters(filters({ status: 'confirmed' }))).toBe(true);
  });
});

describe('validateFilters', () => {
  it('accepts a range, one day, and open ends', () => {
    expect(validateFilters(filters({ from: '2026-10-01', to: '2026-10-28' }))).toBeNull();
    expect(validateFilters(filters({ from: '2026-10-28', to: '2026-10-28' }))).toBeNull();
    expect(validateFilters(filters({ from: '2026-10-28' }))).toBeNull();
    expect(validateFilters(filters({ to: '2026-10-28' }))).toBeNull();
  });

  it('refuses a start after the end', () => {
    expect(validateFilters(filters({ from: '2026-10-29', to: '2026-10-28' }))).toBe('range');
  });

  it('does not judge an invalid date (it is ignored)', () => {
    expect(validateFilters(filters({ from: '2026-13-40', to: '2026-10-28' }))).toBeNull();
  });
});

describe('toPaymentFilters', () => {
  it('sends only the limit for an empty search', () => {
    expect(toPaymentFilters(EMPTY_FILTERS)).toEqual({ limit: 50 });
  });

  it('sends one Berlin day as its start and the start of the next day (to is exclusive)', () => {
    expect(toPaymentFilters(filters({ from: '2026-10-28', to: '2026-10-28' }))).toEqual({
      limit: 50,
      from: '2026-10-28T00:00:00+01:00',
      to: '2026-10-29T00:00:00+01:00',
    });
  });

  it('carries the offset of each midnight across the October change', () => {
    expect(toPaymentFilters(filters({ from: '2026-10-24', to: '2026-10-25' }))).toEqual({
      limit: 50,
      from: '2026-10-24T00:00:00+02:00',
      to: '2026-10-26T00:00:00+01:00',
    });
  });

  it('a range ending in summer stays in summer time', () => {
    expect(toPaymentFilters(filters({ to: '2026-07-15' })).to).toBe('2026-07-16T00:00:00+02:00');
  });

  it('sends text, status, mensa and till', () => {
    expect(
      toPaymentFilters(
        filters({ q: ' usr_student ', status: 'declined', mensaId: 'm1', tillId: 't1' }),
      ),
    ).toEqual({ limit: 50, q: 'usr_student', status: 'declined', mensaId: 'm1', tillId: 't1' });
  });

  it('never sends a till without its mensa, nor a date that is not a date', () => {
    expect(toPaymentFilters(filters({ tillId: 't1', from: '2026-02-30' }))).toEqual({ limit: 50 });
  });
});
