// The dashboard's one i18next instance, created when this file is first imported (main.tsx
// imports it before anything renders), so every page's useTranslation() finds it.
import { createI18n } from '@mensa/i18n';
import { readLanguage } from '@mensa/ui/storage';
import { keyValueStorage } from '../storage';

// The language chosen with the switch on an earlier visit, if any. localStorage is synchronous,
// so unlike the student app (which must first fetch its MMKV key from SecureStore) the saved
// choice goes straight into createI18n: the first frame is already in the right language.
const saved = readLanguage(keyValueStorage);

export const i18n = createI18n({
  // The browser's languages in the user's order of preference (Settings → Languages), e.g.
  // ['de-DE', 'de', 'en-US']. createI18n picks the first German or English one, else English.
  preferredLanguages: navigator.languages,
  // Spread in only when there is one: with exactOptionalPropertyTypes the option must be
  // absent, not `undefined`, when nothing was saved.
  ...(saved !== null && { initialLanguage: saved }),
});
