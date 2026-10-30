// Dates and times in the app's language: "30.10.2026, 09:36" in German, "30 Oct 2026, 09:36"
// in English. Plain TypeScript (Intl is built into Hermes and Node), tested in Node.
//
// Intl.DateTimeFormat does the work: it knows month names, the order of day and month and the
// 24-hour clock for each locale, so we write no date code of our own. The time zone is the
// phone's: a student in Berlin sees Berlin time; the server sends UTC ('…Z').
import type { Language } from '@mensa/i18n';

// 'en-GB', not 'en-US': day before month and a 24-hour clock, like the German format, so the
// two languages read the same way for a student who switches between them.
const LOCALES = { de: 'de-DE', en: 'en-GB' } as const satisfies Record<Language, string>;

// Building a formatter is far slower than using one, and a list formats a date per row; so
// one formatter per language, made on first use and kept (as formatCents does for money).
const formatters = new Map<Language, Intl.DateTimeFormat>();

function formatterFor(language: Language): Intl.DateTimeFormat {
  let formatter = formatters.get(language);
  if (formatter === undefined) {
    formatter = new Intl.DateTimeFormat(LOCALES[language], {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
    formatters.set(language, formatter);
  }
  return formatter;
}

/**
 * An ISO 8601 timestamp as date and time in `language`. A string that is not a date comes
 * back as it is: one odd value from the server should show oddly, not crash the list.
 */
export function formatDateTime(iso: string, language: Language): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return formatterFor(language).format(date);
}
