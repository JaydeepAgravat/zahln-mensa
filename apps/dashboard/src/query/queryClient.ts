// One TanStack Query cache for the whole dashboard, created once when this file loads.
// S7 to S10 put their queries in it (daily totals, the attention list, the search, a payment).
import { QueryClient } from '@tanstack/react-query';

// retry: false because @mensa/api already retries safe requests with backoff (ADR-002); a
// second retry layer here would multiply the attempts. Same setting as the Expo apps.
export const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false } },
});
