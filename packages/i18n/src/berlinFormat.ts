// Times and dates in Europe/Berlin as text, for the apps' lists and details. The arithmetic
// (offset, wall clock) is @mensa/domain's (berlin.ts); this half needs a Language, which lives
// here. The dependency points one way: @mensa/i18n imports @mensa/domain, never the reverse,
// so domain stays free of languages and texts.
//
// Plain arithmetic, not Intl, for the same reason as the day boundary: the Expo apps run on
// Hermes, and these strings must come out the same there, in the browser and in Node tests.
import { berlinWallClock } from '@mensa/domain';
import type { Language } from './index';

const pad = (n: number) => String(n).padStart(2, '0');

/** Whether a time shows seconds too ("09:01:47"). */
export interface BerlinTimeOptions {
  /**
   * The dashboard's payment detail shows seconds: its timeline can hold several events in one
   * minute (created and confirmed are about 2 s apart), and finance compares them with logs.
   */
  seconds?: boolean;
}

/** "09:01" (or "09:01:47"): the Berlin time of an ISO timestamp. Not a date: the text as it came. */
export function formatBerlinTime(iso: string, options: BerlinTimeOptions = {}): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  const wall = berlinWallClock(ms);
  const time = `${pad(wall.getUTCHours())}:${pad(wall.getUTCMinutes())}`;
  return options.seconds === true ? `${time}:${pad(wall.getUTCSeconds())}` : time;
}

/**
 * "31.10.2026, 09:01" (German) or "31/10/2026, 09:01" (English, day first as in en-GB): the
 * Berlin date and time of an ISO timestamp, for the detail and for a search result from
 * another day. With `{ seconds: true }`: "31.10.2026, 09:01:47".
 */
export function formatBerlinDateTime(
  iso: string,
  language: Language,
  options: BerlinTimeOptions = {},
): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  const wall = berlinWallClock(ms);
  const separator = language === 'de' ? '.' : '/';
  const date = [pad(wall.getUTCDate()), pad(wall.getUTCMonth() + 1), wall.getUTCFullYear()].join(
    separator,
  );
  return `${date}, ${formatBerlinTime(iso, options)}`;
}
