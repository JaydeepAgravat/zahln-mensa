// The version guard as a TanStack `structuralSharing` function, for every dashboard query.
//
// TanStack calls structuralSharing(oldData, newData) each time a read is stored, and keeps
// what it returns. Two steps: first the query's own merge decides, by `version`, which copy of
// each payment wins (a read from a replica that lags must never take back a newer state); then
// replaceEqualDeep (TanStack's default) gives back the old objects wherever nothing changed,
// so React skips re-rendering unchanged rows and a poll that brought nothing new re-renders
// nothing.
//
// TanStack types both arguments `unknown` (the option is shared by all queries); for the query
// it is attached to they can only be that query's own data, or undefined before the first
// read. The one cast lives here instead of on every page.
import { replaceEqualDeep } from '@tanstack/react-query';

/** How a query merges a new read into the one on screen (mergeNewest, mergePaymentPage, …). */
export type Merge<T> = (previous: T | undefined, next: T) => T;

export function keepNewest<T>(merge: Merge<T>): (oldData: unknown, newData: unknown) => unknown {
  return (oldData, newData) =>
    replaceEqualDeep(oldData, merge(oldData as T | undefined, newData as T));
}
