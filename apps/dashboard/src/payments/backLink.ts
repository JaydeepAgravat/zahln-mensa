// "Back to the list" on the payment detail: back to the list the payment was opened from,
// with its filters, or to the search when there is none (a pasted link, a reload of an old
// tab, a bookmark).
//
// How the detail knows: the lists' links carry the list's location in react-router's
// navigation state (`<Link state={…}>`), which lives in the history entry: not in the URL, so
// a shared link stays clean, but Back, Forward and a reload keep it. The state is read back
// as `unknown` (anyone can call history.pushState), so it is checked before use, and only the
// two lists are accepted as targets.
import type { Location } from 'react-router';

/** The lists a payment can be opened from. */
const LISTS = ['/attention', '/payments'] as const;

/** Where the detail was opened from: the list's path, its query (the filters) and its state. */
export interface ListOrigin {
  pathname: (typeof LISTS)[number];
  search: string;
  /** The list's own history state, e.g. the search's `{ searchAll: true }`. */
  state: unknown;
}

/** The navigation state a list puts on its links to a payment. */
export interface DetailLinkState {
  from: ListOrigin;
}

/** Where "Back to the list" goes when nothing better is known: the payment search. */
export const DEFAULT_BACK = { to: '/payments', state: null } as const;

function isList(pathname: unknown): pathname is ListOrigin['pathname'] {
  return (LISTS as readonly unknown[]).includes(pathname);
}

/**
 * The state for a link from the list at `location` to a payment. Null when the page is not a
 * list (then the detail falls back to the search).
 */
export function detailLinkState(
  location: Pick<Location, 'pathname' | 'search' | 'state'>,
): DetailLinkState | null {
  if (!isList(location.pathname)) return null;
  return {
    from: { pathname: location.pathname, search: location.search, state: location.state },
  };
}

/**
 * Where "Back to the list" goes, from the detail's navigation state: the list with its
 * filters and its own state, or the search. A query that does not start with "?" is dropped
 * rather than glued onto the path.
 */
export function backTarget(state: unknown): { to: string; state: unknown } {
  if (typeof state !== 'object' || state === null || !('from' in state)) return DEFAULT_BACK;
  const { from } = state;
  if (typeof from !== 'object' || from === null || !('pathname' in from)) return DEFAULT_BACK;
  if (!isList(from.pathname)) return DEFAULT_BACK;
  const search =
    'search' in from && typeof from.search === 'string' && from.search.startsWith('?')
      ? from.search
      : '';
  return { to: `${from.pathname}${search}`, state: 'state' in from ? from.state : null };
}
