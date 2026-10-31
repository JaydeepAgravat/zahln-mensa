// The three calls our on-device stores need from MMKV: read a string, write a string, delete.
//
// MMKV's own type has many more methods (numbers, buffers, encryption …). The intent store and
// the language store only take this small slice, for two reasons:
// - tests pass memoryKeyValue() below and run in plain Node; importing react-native-mmkv
//   there would fail, because it needs the native module;
// - if MMKV ever has to go (PLAN risk "MMKV build trouble"), anything with these three calls
//   (expo-sqlite/kv-store, say) can take its place without touching the stores.
// Synchronous on purpose: the pay intent must be on disk BEFORE the POST starts, and a
// synchronous write cannot be overtaken by the request that follows it.

/** A string key-value store. A real MMKV instance fits this type as it is. */
export interface KeyValueStorage {
  getString(key: string): string | undefined;
  set(key: string, value: string): void;
  remove(key: string): boolean;
}

/** A KeyValueStorage in a Map, for tests (and as the "no disk" fallback, see appStorage.ts). */
export function memoryKeyValue(initial: Record<string, string> = {}): KeyValueStorage {
  const values = new Map(Object.entries(initial));
  return {
    getString: (key) => values.get(key),
    set: (key, value) => {
      values.set(key, value);
    },
    remove: (key) => values.delete(key),
  };
}
