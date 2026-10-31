// The dashboard's one key-value storage, opened when this file loads. Unlike the student app
// (MMKV behind a key from SecureStore, async), localStorage is synchronous and needs no
// preparing, so the saved language can be read before the first render (src/i18n/index.ts).
import { localStorageKeyValue } from './localStorageKeyValue';

export const keyValueStorage = localStorageKeyValue();
