// Orders and payments carry a `version` number that the server only ever increases.
// Reads can arrive out of date: a GET can return an earlier state than one we already
// showed (a slow response overtaken by a newer one, a server replica behind the primary).
// So we never replace what is on screen with a lower version: a "Paid" must not flip
// back to "Paying" because an old answer arrived late.

/** Anything the server versions: orders and payments. */
export interface Versioned {
  version: number;
}

/**
 * Picks which of two reads of the same order or payment to keep: newest wins.
 *
 * - No current value yet: take the incoming one.
 * - Incoming version is higher: take it.
 * - Equal versions: take the incoming one too. An order that expires keeps the same
 *   version, so "equal" can still carry a new status (pending → expired); refusing it
 *   would leave the screen stuck on the old status.
 * - Incoming version is lower: it is a stale read; keep the current one.
 *
 * When current is kept, the very same object is returned (not a copy). React and
 * TanStack Query compare by reference, so an ignored stale poll causes no re-render.
 */
export function mergeNewest<T extends Versioned>(current: T | undefined, incoming: T): T {
  if (current === undefined || incoming.version >= current.version) {
    return incoming;
  }
  return current;
}

/** True when incoming is older than what we already have, i.e. mergeNewest would ignore it. */
export function isStale<T extends Versioned>(current: T | undefined, incoming: T): boolean {
  return current !== undefined && incoming.version < current.version;
}
