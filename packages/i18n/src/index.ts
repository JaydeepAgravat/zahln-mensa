// Public API of @mensa/i18n. Apps import from '@mensa/i18n' only.
// Used by the Expo apps AND the web dashboard, so nothing here imports Expo or React Native:
// the device's languages are passed in (expo-localization in the apps, navigator.languages on web).
import type { MoneyLocale } from '@mensa/domain';
import i18next, { type i18n } from 'i18next';
import { initReactI18next } from 'react-i18next';
import { resources } from './resources';

/** The app languages, German first: ZAHLN is a German mensa system. */
export const languages = ['de', 'en'] as const;
export type Language = (typeof languages)[number];

/**
 * Anything that is not German or English shows English. Students in a German mensa come from
 * everywhere; a French or Turkish student is more likely to read English than German.
 */
export const fallbackLanguage: Language = 'en';

function isLanguage(value: string): value is Language {
  return (languages as readonly string[]).includes(value);
}

/**
 * Picks the app language from the device's preferred languages (most preferred first).
 * Only the base language counts: 'de-AT' and 'de-CH' are German, 'en-IN' is English.
 * The first tag that is German or English wins; if none is, English.
 */
export function pickLanguage(preferred: readonly string[]): Language {
  for (const tag of preferred) {
    // 'de-DE' → 'de'. Some Android versions report 'de_DE', so split on both.
    const base = tag.split(/[-_]/)[0]?.toLowerCase() ?? '';
    if (isLanguage(base)) return base;
  }
  return fallbackLanguage;
}

/** The money format for a language. Formatting itself stays in @mensa/domain (formatCents). */
export function moneyLocaleFor(language: Language): MoneyLocale {
  // A map, not `return language`: adding a third language must force a decision here.
  const map = { de: 'de', en: 'en' } as const satisfies Record<Language, MoneyLocale>;
  return map[language];
}

export interface CreateI18nOptions {
  /** The device's languages, most preferred first, as BCP 47 tags ('de-DE', 'en-GB'). */
  preferredLanguages: readonly string[];
  /** A language the user chose in the app; wins over the device languages. */
  initialLanguage?: Language;
}

/**
 * Creates a ready-to-use i18next instance with both languages loaded.
 * Call it once per app, at start-up. It also registers the instance with react-i18next, so
 * useTranslation() finds it without an <I18nextProvider>.
 */
export function createI18n({ preferredLanguages, initialLanguage }: CreateI18nOptions): i18n {
  // A fresh instance, not i18next's global one: tests can create several without sharing state.
  const instance = i18next.createInstance();
  // init() returns a promise, but with the resources inline and initAsync: false the instance
  // is fully ready when init() returns, so there is nothing to wait for.
  void instance.use(initReactI18next).init({
    resources,
    lng: initialLanguage ?? pickLanguage(preferredLanguages),
    supportedLngs: languages,
    fallbackLng: fallbackLanguage,
    // Load synchronously: t() works on the very first render, no loading screen.
    initAsync: false,
    // React already escapes text it renders; escaping here too would show "&amp;" on screen.
    interpolation: { escapeValue: false },
  });
  return instance;
}

// Apps take the hook from here, so they depend on one package for translations, and the
// instance registered by createI18n and the hook are guaranteed to come from the same copy of
// react-i18next (two copies would each have their own "current instance" and t() would be empty).
export { useTranslation } from 'react-i18next';
export { resources } from './resources';
export { formatBerlinDateTime, formatBerlinTime, type BerlinTimeOptions } from './berlinFormat';
export {
  eventLabelKey,
  PAYMENT_EVENT_TYPES,
  type EventLabelKey,
  type PaymentEventType,
} from './eventLabel';
