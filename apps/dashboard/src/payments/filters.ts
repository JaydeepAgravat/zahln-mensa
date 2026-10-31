// The payment search's filters: read from the URL, written back to it, checked, and turned into
// the API's query parameters. Pure, so Vitest checks every rule (filters.test.ts).
//
// Why the URL (/payments?q=usr_student&status=declined&from=2026-10-28&to=2026-10-28): a search
// is then a link finance can send, Back returns to the search before, and a reload (or the
// login after a reload) brings back the same filters and results. The URL holds the SUBMITTED
// search; the form's fields are a draft until "Search".
//
// The CSV export (export/exportPayments.ts) takes toPaymentFilters of the same submitted search
// and walks `nextCursor` with `limit: 200` (the server's maximum) instead of 50, so the file and
// the table can never disagree about which payments a filter means.
import type { PaymentFilters, PaymentStatus } from '@mensa/api';
import { isValidDate, shiftBerlinDate, startOfBerlinDay } from '@mensa/domain';

/** The search as the form and the URL hold it: plain strings, '' for "any". */
export interface SearchFilters {
  /** A payment, order or payer id, or the start of one. */
  q: string;
  status: PaymentStatus | '';
  mensaId: string;
  /** Only together with mensaId: the till select lists the chosen mensa's tills. */
  tillId: string;
  /** "YYYY-MM-DD", a Berlin day, included. */
  from: string;
  /** "YYYY-MM-DD", a Berlin day, INCLUDED (the API's `to` is exclusive; see toPaymentFilters). */
  to: string;
}

export const EMPTY_FILTERS: SearchFilters = {
  q: '',
  status: '',
  mensaId: '',
  tillId: '',
  from: '',
  to: '',
};

/** 50 rows a page, the server's default: one screen of a desktop table, fast to load. */
export const SEARCH_PAGE_SIZE = 50;

const STATUSES: readonly PaymentStatus[] = ['pending', 'confirmed', 'declined'];
const KEYS = ['q', 'status', 'mensaId', 'tillId', 'from', 'to'] as const;

function isStatus(value: string): value is PaymentStatus {
  return (STATUSES as readonly string[]).includes(value);
}

/**
 * The search the URL names. Anyone can type a URL, so every value is checked: an unknown
 * status and a date that is not a real "YYYY-MM-DD" are ignored (as if not set), a till
 * without a mensa is dropped (the form could not show it), and q is trimmed.
 */
export function filtersFromParams(params: URLSearchParams): SearchFilters {
  const get = (key: string) => (params.get(key) ?? '').trim();
  const status = get('status');
  const mensaId = get('mensaId');
  const from = get('from');
  const to = get('to');
  return {
    q: get('q'),
    status: isStatus(status) ? status : '',
    mensaId,
    tillId: mensaId === '' ? '' : get('tillId'),
    from: isValidDate(from) ? from : '',
    to: isValidDate(to) ? to : '',
  };
}

/** The URL's query for a search, without the empty values (a short, readable link). */
export function paramsFromFilters(filters: SearchFilters): URLSearchParams {
  const params = new URLSearchParams();
  for (const key of KEYS) {
    const value = filters[key].trim();
    if (value !== '') params.set(key, value);
  }
  return params;
}

/** True when at least one filter is set. */
export function hasFilters(filters: SearchFilters): boolean {
  return KEYS.some((key) => filters[key].trim() !== '');
}

/** Why a search cannot be sent. */
export type FiltersError = 'range';

/**
 * Checks a search before it is sent: a start day after the end day can match nothing, so it
 * gets a sentence and no request. Dates that are not real dates are not an error here: they
 * are ignored (filtersFromParams and toPaymentFilters drop them).
 */
export function validateFilters(filters: SearchFilters): FiltersError | null {
  const { from, to } = filters;
  if (isValidDate(from) && isValidDate(to) && from > to) return 'range';
  return null;
}

/**
 * The API's query parameters for a search (without the cursor).
 *
 * The days become instants with Berlin's offset on that day: `from` is the start of the from
 * day ("created at or after"); `to` is the start of the day AFTER the to day, because the
 * API's `to` is exclusive ("created before") and the screen's is inclusive: from = to =
 * 28 Oct means the whole of 28 Oct, 2026-10-28T00:00:00+01:00 up to 2026-10-29T00:00:00+01:00.
 * Each instant carries the offset of its own midnight, so a range across a DST change is
 * exact (25 Oct 2026 starts at +02:00, 26 Oct at +01:00).
 */
export function toPaymentFilters(filters: SearchFilters): PaymentFilters {
  const api: PaymentFilters = { limit: SEARCH_PAGE_SIZE };
  const q = filters.q.trim();
  if (q !== '') api.q = q;
  if (filters.status !== '') api.status = filters.status;
  if (filters.mensaId !== '') {
    api.mensaId = filters.mensaId;
    if (filters.tillId !== '') api.tillId = filters.tillId;
  }
  if (isValidDate(filters.from)) api.from = startOfBerlinDay(filters.from);
  if (isValidDate(filters.to)) api.to = startOfBerlinDay(shiftBerlinDate(filters.to, 1));
  return api;
}
