// The till's one i18next instance, created when this file is first imported (app start).
// app/_layout.tsx imports it before anything renders, so every screen's useTranslation() finds it.
import { createI18n } from '@mensa/i18n';
import { readLanguage } from '@mensa/ui/storage';
import { getLocales } from 'expo-localization';
import { keyValueStorage } from '@/storage/appStorage';

// getLocales() lists the device's languages, most preferred first (e.g. 'de-DE', then 'en-US').
// On the web expo-localization reads navigator.languages, so the browser's order counts there.
// createI18n picks the first German or English one, else English.
export const i18n = createI18n({
  preferredLanguages: getLocales().map((locale) => locale.languageTag),
});

/**
 * Switches to the language saved with the in-app switch, if there is one. Called by
 * app/_layout.tsx right after the storage is opened, before any screen renders.
 */
export function applySavedLanguage(): void {
  const saved = readLanguage(keyValueStorage());
  // With the texts bundled (initAsync: false), the switch is done when this returns.
  if (saved !== null && saved !== i18n.language) void i18n.changeLanguage(saved);
}
