// The day the totals page shows, read from the URL (?date=YYYY-MM-DD), and the rules of the
// day controls. Pure, so Vitest checks them without a browser.
//
// Why the URL: a day is then a link a finance clerk can send ("look at 28 October"), the
// browser's Back button goes to the day before the last click, and a reload shows the same
// day. Component state would forget all three.
import { isValidDate } from '@mensa/domain';
import type { Language } from '@mensa/i18n';

/** The query parameter that holds the day. */
export const DATE_PARAM = 'date';

/**
 * The day to show: the URL's `date` when it is a real date not after today; otherwise today
 * (Berlin, by server time). A typo ("2026-13-40"), a missing date and a day in the future
 * (no takings yet, and the date input's `max` forbids it) all fall back to today; the page
 * then writes today into the URL, so what the address bar says is what the screen shows.
 */
export function dateFromParams(params: URLSearchParams, todayDate: string): string {
  const value = params.get(DATE_PARAM);
  if (value === null || !isValidDate(value)) return todayDate;
  // "YYYY-MM-DD" strings sort like the dates they name, so a string comparison is enough.
  return value > todayDate ? todayDate : value;
}

/** "Next day" works up to today; there are no totals for tomorrow. */
export function canGoForward(date: string, today: string): boolean {
  return date < today;
}

/**
 * "31 October 2026" / "31. Oktober 2026" for the page heading.
 *
 * Intl here, unlike the day boundary (shared arithmetic in @mensa/domain): this is only how a
 * date that is already decided is written, and a month name in two languages needs locale
 * data, which every browser ships in full. The day boundary must agree with the till to the
 * second and be testable without the engine's time-zone data, so it stays arithmetic.
 * Noon UTC names an instant that lies on the same calendar day in Berlin whatever the season,
 * and `timeZone: 'Europe/Berlin'` keeps the PC's own zone out of it.
 */
export function formatDayHeading(date: string, language: Language): string {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  const noon = Date.UTC(year, month - 1, day, 12);
  return new Intl.DateTimeFormat(language === 'de' ? 'de-DE' : 'en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Europe/Berlin',
  }).format(noon);
}

/**
 * The day a value from the date input stands for, or null when it is not one yet: "" while a
 * date is half typed, a date that does not exist, or a day after today (the input's `max`
 * stops the calendar, not typing).
 */
export function acceptTypedDate(value: string, today: string): string | null {
  return isValidDate(value) && value <= today ? value : null;
}
