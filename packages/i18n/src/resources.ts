// The translations, and the type that makes every t('…') key checked by the compiler.
import de from './de.json';
import en from './en.json';

/**
 * Both languages in the shape i18next wants: language → namespace → keys.
 * One namespace ("translation", i18next's default) is enough for an app this size.
 */
export const resources = {
  de: { translation: de },
  en: { translation: en },
} as const;

// Module augmentation: we add fields to an interface that i18next declares empty on purpose.
// i18next's types then know every key in en.json, so `t('status.order.opne')` is a compile
// error and the editor autocompletes keys. English is the reference shape; i18n.test.ts proves
// de.json has exactly the same keys, so German cannot fall behind silently.
// It lives in this file (not a separate .d.ts) because index.ts imports this file, so every
// program that imports @mensa/i18n also sees the augmentation, apps included.
declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'translation';
    resources: { translation: typeof en };
    // Also check the key when a default text is passed: t('missing.key', 'Fallback') must fail too.
    strictKeyChecks: true;
  }
}
