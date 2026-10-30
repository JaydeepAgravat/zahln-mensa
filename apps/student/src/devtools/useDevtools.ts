// Connects the running app to Rozenite's panels in React Native DevTools: TanStack Query
// (cache and query state), Network Activity (every request and response), Performance Monitor
// (marks and measures) and Storage (MMKV, added when the app gets storage).
//
// Only with `pnpm dev:rozenite`. Otherwise metro.config.js resolves every '@rozenite/*' import
// to an empty module, the imports below are undefined at runtime, and useDevtools is the no-op.
// The types still describe the real hooks; the typeof check is what reflects the bundle.
import { useNetworkActivityDevTools } from '@rozenite/network-activity-plugin';
import { usePerformanceMonitorDevTools } from '@rozenite/performance-monitor-plugin';
import { useRozeniteStoragePlugin } from '@rozenite/storage-plugin';
import { useTanStackQueryDevTools } from '@rozenite/tanstack-query-plugin';
import type { QueryClient } from '@tanstack/react-query';

// No storage adapters yet (MMKV arrives with the pay flow). One constant array, so the hook
// does not see a "new" list on every render.
const STORAGES: Parameters<typeof useRozeniteStoragePlugin>[0]['storages'] = [];

function useRozenite(queryClient: QueryClient): void {
  useTanStackQueryDevTools(queryClient);
  useNetworkActivityDevTools();
  usePerformanceMonitorDevTools();
  useRozeniteStoragePlugin({ storages: STORAGES });
}

function useNothing(): void {}

// Decided once when the module loads, never between renders, so the hooks run in the same
// order every render (the Rules of Hooks).
const rozeniteBundled = __DEV__ && typeof useTanStackQueryDevTools === 'function';

export const useDevtools: (queryClient: QueryClient) => void = rozeniteBundled
  ? useRozenite
  : useNothing;
