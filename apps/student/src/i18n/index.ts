// The app's one i18next instance, created when this file is first imported (app start).
// app/_layout.tsx imports it before anything renders, so every screen's useTranslation() finds it.
import { createI18n } from '@mensa/i18n';
import { getLocales } from 'expo-localization';

// getLocales() lists the phone's languages, most preferred first (e.g. 'de-DE', then 'en-US').
// createI18n picks the first German or English one, else English.
// Not persisted yet: a language chosen with the in-app switch lasts until the app is restarted.
// F6 adds storage and passes the saved choice as `initialLanguage`.
export const i18n = createI18n({
  preferredLanguages: getLocales().map((locale) => locale.languageTag),
});
