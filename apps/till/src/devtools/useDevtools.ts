// Connects the running till to Rozenite's panels in React Native DevTools: TanStack Query
// (cache and query state), Network Activity (every request and response), Performance Monitor
// (marks and measures) and Storage (the till's MMKV: the saved language now, from S3 the
// order and refund intents).
//
// Only with `pnpm dev:rozenite`, and only on Android and iOS. Otherwise metro.config.js resolves
// every '@rozenite/*' import to an empty module, the imports below are undefined at runtime, and
// useDevtools is the no-op. The types still describe the real hooks; the checks below are what
// reflect the bundle.
import { useNetworkActivityDevTools } from '@rozenite/network-activity-plugin';
import { usePerformanceMonitorDevTools } from '@rozenite/performance-monitor-plugin';
import { createMMKVStorageAdapter, useRozeniteStoragePlugin } from '@rozenite/storage-plugin';
import { useTanStackQueryDevTools } from '@rozenite/tanstack-query-plugin';
import type { QueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { Platform } from 'react-native';
import type { MMKV } from 'react-native-mmkv';

type Storages = Parameters<typeof useRozeniteStoragePlugin>[0]['storages'];

/**
 * The till's MMKV opens synchronously before the first render, so `mmkv` is already there;
 * it is null only if the storage could not be opened. useMemo keeps the same list between
 * renders: the plugin re-reads its storages whenever it gets a new array.
 * MMKV v4 instances do not expose their id, so the adapter wants them by name.
 */
function useRozenite(queryClient: QueryClient, mmkv: MMKV | null): void {
  useTanStackQueryDevTools(queryClient);
  useNetworkActivityDevTools();
  usePerformanceMonitorDevTools();
  const storages = useMemo<Storages>(
    () => (mmkv === null ? [] : [createMMKVStorageAdapter({ storages: { till: mmkv } })]),
    [mmkv],
  );
  useRozeniteStoragePlugin({ storages });
}

function useNothing(): void {}

// Decided once when the module loads, never between renders, so the hooks run in the same
// order every render (the Rules of Hooks). The web check is explicit although Metro already
// empties these imports for the web: the panels need React Native DevTools, which a browser tab
// does not connect to, so the web must never run the plugin hooks, whatever the resolver does.
const rozeniteBundled =
  __DEV__ && Platform.OS !== 'web' && typeof useTanStackQueryDevTools === 'function';

export const useDevtools: (queryClient: QueryClient, mmkv: MMKV | null) => void = rozeniteBundled
  ? useRozenite
  : useNothing;
