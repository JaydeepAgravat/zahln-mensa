// The History list's data: GET /payments page by page, with TanStack's useInfiniteQuery.
//
// - Pages: the first read has no cursor; each answer's `nextCursor` is the next page's
//   param, until it is null (getNextPageParam then returns undefined: hasNextPage false).
// - Version merge: every new read goes through mergePages (higher version wins per payment),
//   wired in as `structuralSharing`, the hook TanStack calls with (old data, new data)
//   whenever it stores a read.
// - Polling: while a loaded row is pending, read again after 5 s, 10 s, then every 15 s.
// - Cache: page 1 is saved in MMKV after every successful read and shown at once on the next
//   open (initialData), while the fresh read runs.
import { paymentsQuery, queryKeys } from '@mensa/api';
import { replaceEqualDeep, useInfiniteQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '@/api';
import { historyCache } from '@/storage/appStorage';
import {
  flattenPages,
  historyPollMs,
  mergePages,
  toHistoryPage,
  type HistoryPage,
  type HistoryPages,
} from './pages';

/**
 * 20 payments per page (the server's default is 50, its maximum 200). About two screens on a
 * small phone: page 1 arrives fast on a slow connection, and the next page is asked for well
 * before the student reaches the end.
 */
export const PAGE_SIZE = 20;

export function useHistory(username: string) {
  // Read once, when the screen opens: a synchronous MMKV read, no waiting.
  const [cached] = useState(() => historyCache().read(username));

  return useInfiniteQuery({
    // ['payments', { limit: 20 }]. The cursor is NOT in the key: all pages of one list live
    // under one key, and TanStack passes the cursor to queryFn as `pageParam`.
    queryKey: queryKeys.payments({ limit: PAGE_SIZE }),
    queryFn: async ({ pageParam, signal }): Promise<HistoryPage> => {
      const filters =
        pageParam === undefined ? { limit: PAGE_SIZE } : { limit: PAGE_SIZE, cursor: pageParam };
      // The shared query options' queryFn does the request (time limit, retries, problem+json);
      // we only use its fetch, under our own key.
      const page = toHistoryPage(await paymentsQuery(api, filters).queryFn({ signal }));
      // Only page 1 is cached, and only after a successful read (a failed one throws above).
      if (pageParam === undefined) historyCache().write(username, page);
      return page;
    },
    initialPageParam: undefined as string | undefined,
    // null on the last page → undefined, which TanStack reads as "no next page".
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    // Off, like every query in this app: @mensa/api already retries GETs with backoff.
    retry: false,
    // Shown at once; `initialDataUpdatedAt` tells TanStack how old it is. staleTime is 0 (the
    // default), so data from any earlier moment is stale and the fresh read starts right away.
    initialData: () =>
      cached === null ? undefined : { pages: [cached.page], pageParams: [undefined] },
    initialDataUpdatedAt: () => cached?.savedAt,
    // TanStack types both arguments `unknown`, because the option is shared by every kind of
    // query. For THIS query they can only be its own data (HistoryPages, or undefined before
    // the first read), so the cast says nothing new. replaceEqualDeep is TanStack's default
    // sharing: rows that did not change keep their old object, so the memoised rows do not
    // re-render after every poll.
    structuralSharing: (oldData, newData) =>
      replaceEqualDeep(
        oldData,
        mergePages(oldData as HistoryPages | undefined, newData as HistoryPages),
      ),
    // TanStack calls this after every read with the query itself. Reads so far = successful
    // + failed ones; minus 1, so the count is 0 right after the first read.
    refetchInterval: (query) =>
      historyPollMs(
        flattenPages(query.state.data?.pages ?? []),
        query.state.dataUpdateCount + query.state.errorUpdateCount - 1,
      ),
  });
}
