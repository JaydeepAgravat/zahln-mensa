// Reads each fresh pending payment again (GET /payments/{id}) until the server decides, and
// writes every answer into the History list's cache, so the row changes colour in place.
//
// Why not refetch the list: an infinite query refetches as a whole, so with three pages loaded
// one "poll" is three GET /payments requests, every 15 s, to learn about one row. One small
// read per fresh payment answers the same question.
import { paymentQuery, queryKeys, type PaymentDetail } from '@mensa/api';
import { queryOptions, replaceEqualDeep, useQueries, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { api } from '@/api';
import { mergeDetail } from './detail';
import { applyPaymentToPages, type HistoryPages } from './pages';
import { freshPollMs } from './pending';
import { PAGE_SIZE } from './useHistory';

/** `ids`: the payments to watch (polledIds(fresh)); an empty list reads nothing. */
export function useFreshPendingPolls(ids: readonly string[]): void {
  const queryClient = useQueryClient();
  const answers = useQueries({
    // queryOptions() only adds types: inside a .map(), TanStack cannot infer what
    // refetchInterval's `query` holds without it.
    queries: ids.map((id) =>
      queryOptions({
        // The same key as the detail screen (['payment', id]): an answer one of them gets is
        // the other's too, and both merge reads by version in the same way.
        ...paymentQuery(api, id),
        structuralSharing: (oldData, newData) =>
          replaceEqualDeep(
            oldData,
            mergeDetail(oldData as PaymentDetail | undefined, newData as PaymentDetail),
          ),
        // Reads so far = answers + failures, minus 1 (0 right after the first read).
        refetchInterval: (query) =>
          freshPollMs(
            query.state.data?.status,
            query.state.dataUpdateCount + query.state.errorUpdateCount - 1,
          ),
        // A list is not money: when the app is in the background, waiting is fine. The pay
        // screen's polls run in the background on purpose (see usePayIntent); these do not.
        refetchIntervalInBackground: false,
      }),
    ),
  }).map((result) => result.data);

  // Every answer goes into the list, whoever fetched it (this hook, or the detail screen
  // polling the same key). applyPaymentToPages hands back the same object when the answer
  // changes nothing; we then skip the write, which would otherwise re-render the list and
  // run this effect again. No dependency list: it runs after every render of History, which
  // costs one cache lookup and a compare per watched payment.
  useEffect(() => {
    const listKey = queryKeys.payments({ limit: PAGE_SIZE });
    for (const payment of answers) {
      if (payment === undefined) continue;
      const current = queryClient.getQueryData<HistoryPages>(listKey);
      const next = applyPaymentToPages(current, payment);
      if (next !== current) queryClient.setQueryData<HistoryPages>(listKey, next);
    }
  });
}
