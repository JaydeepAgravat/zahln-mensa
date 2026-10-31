// Deutsch | English: the web twin of the Expo apps' switch (@mensa/ui), drawn in the DOM.
//
// A radio group, because exactly one language is chosen, built from two buttons with the ARIA
// radio pattern (https://www.w3.org/WAI/ARIA/apg/patterns/radio/):
// - role="radiogroup" with a name ("Language"), role="radio" + aria-checked on each button;
// - one Tab stop for the whole group (the chosen button has tabIndex 0, the other -1), and the
//   arrow keys move between the two, choosing as they go, like native radio buttons.
// Each button carries lang="de" / lang="en", so a screen reader says "Deutsch" with a German
// voice even while the page is in English.
//
// The choice is saved with the shared saveLanguage into localStorage (src/storage), so it
// survives a reload; i18next re-renders every translated text at once.
import { languages, useTranslation, type Language } from '@mensa/i18n';
import { saveLanguage } from '@mensa/ui/storage';
import { useRef, type KeyboardEvent } from 'react';
import { keyValueStorage } from '../storage';
import styles from './LanguageSwitch.module.css';

export function LanguageSwitch() {
  const { t, i18n } = useTranslation();
  const current = languages.find((language) => language === i18n.resolvedLanguage) ?? 'en';
  const buttons = useRef(new Map<Language, HTMLButtonElement>());

  function choose(language: Language): void {
    if (language === current) return;
    saveLanguage(keyValueStorage, language);
    // Resolves at once: both languages are bundled (initAsync: false in createI18n).
    void i18n.changeLanguage(language);
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number): void {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (step === undefined) return;
    event.preventDefault();
    // Wraps around: right from the last goes to the first.
    const next = languages[(index + step + languages.length) % languages.length];
    if (next === undefined) return;
    choose(next);
    buttons.current.get(next)?.focus();
  }

  return (
    <div role="radiogroup" aria-label={t('language.switch')} className={styles.group}>
      {languages.map((language, index) => {
        const checked = language === current;
        return (
          <button
            key={language}
            ref={(element) => {
              if (element) buttons.current.set(language, element);
              else buttons.current.delete(language);
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={checked ? 0 : -1}
            lang={language}
            className={styles.option}
            onClick={() => choose(language)}
            onKeyDown={(event) => onKeyDown(event, index)}
          >
            {t(`language.${language}`)}
          </button>
        );
      })}
    </div>
  );
}
