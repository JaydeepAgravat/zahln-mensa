// The language the student chose with the in-app switch, kept across restarts (MMKV key
// `language`). Without a saved choice the app follows the device language (createI18n).
// Plain TypeScript on the KeyValueStorage slice, so Vitest tests it in Node.
import { languages, type Language } from '@mensa/i18n';
import type { KeyValueStorage } from './keyValue';

export const LANGUAGE_KEY = 'language';

/** The saved language, or null when none was chosen (or what is stored is not one we have). */
export function readLanguage(storage: KeyValueStorage): Language | null {
  const value = storage.getString(LANGUAGE_KEY);
  return languages.find((language) => language === value) ?? null;
}

export function saveLanguage(storage: KeyValueStorage, language: Language): void {
  storage.set(LANGUAGE_KEY, language);
}
