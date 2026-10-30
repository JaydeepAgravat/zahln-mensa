// The app's one i18next instance, created when this file is first imported (app start).
// app/_layout.tsx imports it before anything renders, so every screen's useTranslation() finds it.
import { createI18n } from '@mensa/i18n';
import { getLocales } from 'expo-localization';
import { keyValueStorage } from '@/storage/appStorage';
import { readLanguage } from '@/storage/language';

// getLocales() lists the phone's languages, most preferred first (e.g. 'de-DE', then 'en-US').
// createI18n picks the first German or English one, else English.
export const i18n = createI18n({
  preferredLanguages: getLocales().map((locale) => locale.languageTag),
});

/**
 * Switches to the language saved with the in-app switch, if there is one. Called by
 * app/_layout.tsx once the storage is open, before the start gate lets any screen show.
 *
 * Why not pass it to createI18n as `initialLanguage`: the saved choice lives in the encrypted
 * MMKV file, whose key must first be read from SecureStore (async), but the instance must exist
 * at import time, because the start screen ("Signing you in…") already uses t(). So the
 * instance starts in the device language and switches before the first real screen renders.
 * The only text that can appear in the device language is that one start line, for the few
 * milliseconds the key takes.
 */
export function applySavedLanguage(): void {
  const saved = readLanguage(keyValueStorage());
  // With the texts bundled (initAsync: false), the switch is done when this returns.
  if (saved !== null && saved !== i18n.language) void i18n.changeLanguage(saved);
}
