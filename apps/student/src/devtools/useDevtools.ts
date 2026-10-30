// Connects the running app to Rozenite's panels in React Native DevTools: TanStack Query
// (cache and query state), Network Activity (every request and response), Performance Monitor
// (marks and measures) and Storage (the app's MMKV file: watch `payIntent` appear before the
// pay POST and disappear after the final answer).
//
// Only with `pnpm dev:rozenite`. Otherwise metro.config.js resolves every '@rozenite/*' import
// to an empty module, the imports below are undefined at runtime, and useDevtools is the no-op.
// The types still describe the real hooks; the typeof check is what reflects the bundle.
import { useNetworkActivityDevTools } from '@rozenite/network-activity-plugin';
import { usePerformanceMonitorDevTools } from '@rozenite/performance-monitor-plugin';
import { createMMKVStorageAdapter, useRozeniteStoragePlugin } from '@rozenite/storage-plugin';
import { useTanStackQueryDevTools } from '@rozenite/tanstack-query-plugin';
import type { QueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { MMKV } from 'react-native-mmkv';

type Storages = Parameters<typeof useRozeniteStoragePlugin>[0]['storages'];

/**
 * `mmkv` is null until the storage has opened at start (its key comes from SecureStore), so
 * the list is built when it arrives. useMemo keeps the same list between renders: the plugin
 * re-reads its storages whenever it gets a new array.
 * MMKV v4 instances do not expose their id, so the adapter wants them by name.
 */
function useRozenite(queryClient: QueryClient, mmkv: MMKV | null): void {
  useTanStackQueryDevTools(queryClient);
  useNetworkActivityDevTools();
  usePerformanceMonitorDevTools();
  const storages = useMemo<Storages>(
    () => (mmkv === null ? [] : [createMMKVStorageAdapter({ storages: { mensa: mmkv } })]),
    [mmkv],
  );
  useRozeniteStoragePlugin({ storages });
}

function useNothing(): void {}

// Decided once when the module loads, never between renders, so the hooks run in the same
// order every render (the Rules of Hooks).
const rozeniteBundled = __DEV__ && typeof useTanStackQueryDevTools === 'function';

export const useDevtools: (queryClient: QueryClient, mmkv: MMKV | null) => void = rozeniteBundled
  ? useRozenite
  : useNothing;
