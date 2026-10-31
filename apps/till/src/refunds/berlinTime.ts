// Time in Europe/Berlin, the mensa's own clock: where "today" starts for the refunds list, and
// the times the list and the detail show. Pure, so Vitest checks both sides of a DST change.
//
// Why not the tablet's time zone: an emulator (and a till set up by someone abroad) may run on
// UTC, and then "today" would start at 01:00 or 02:00 Berlin time, hiding the first hour of
// sales. Why not Intl's `timeZone: 'Europe/Berlin'`: it would work on Hermes today, but the
// rule is short and fixed by EU law (summer time from the last Sunday of March to the last
// Sunday of October, switching at 01:00 UTC), and as plain arithmetic it is exact, has no
// dependency on the engine's time-zone data, and can be tested to the second.
import type { Language } from '@mensa/i18n';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** 00:00 UTC of the last Sunday of `month0` (0 = January) in `year`. */
function lastSundayUtc(year: number, month0: number): number {
  // Day 0 of the next month is the last day of this one.
  const lastDay = Date.UTC(year, month0 + 1, 0);
  return lastDay - new Date(lastDay).getUTCDay() * DAY_MS;
}

/**
 * Berlin's offset from UTC at the instant `utcMs`: +2 h in summer time (CEST), else +1 h (CET).
 * Summer time runs from the last Sunday of March, 01:00 UTC, to the last Sunday of October,
 * 01:00 UTC (EU directive 2000/84/EC).
 */
export function berlinOffsetMs(utcMs: number): number {
  const year = new Date(utcMs).getUTCFullYear();
  const start = lastSundayUtc(year, 2) + HOUR_MS;
  const end = lastSundayUtc(year, 9) + HOUR_MS;
  return utcMs >= start && utcMs < end ? 2 * HOUR_MS : HOUR_MS;
}

/** Berlin wall-clock time as a Date whose UTC fields ARE the Berlin fields (for formatting). */
function wallClock(utcMs: number): Date {
  return new Date(utcMs + berlinOffsetMs(utcMs));
}

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * The instant today began in Berlin, as ISO 8601 with Berlin's offset at that moment:
 * "2026-10-31T00:00:00+01:00". The API's `from` filter takes it as it is ("created at or
 * after"). `nowMs` is server time (serverClock.now()), so a tablet clock that is off cannot
 * move the day.
 *
 * Midnight never falls inside a change (Berlin switches at 02:00 and 03:00 local time), so
 * exactly one of the two offsets gives back midnight; the check below picks it. On the day of
 * a change, midnight still has the offset of the day before (e.g. +02:00 on 25 Oct 2026).
 */
export function startOfTodayBerlin(nowMs: number): string {
  // Today's 00:00 on the Berlin wall clock, counted as if it were UTC.
  const midnightWall = Math.floor((nowMs + berlinOffsetMs(nowMs)) / DAY_MS) * DAY_MS;
  // The real instant: wall time minus the offset that is in force at that instant.
  const winter = midnightWall - HOUR_MS;
  const offset = berlinOffsetMs(winter) === HOUR_MS ? HOUR_MS : 2 * HOUR_MS;
  const day = new Date(midnightWall);
  const date = `${day.getUTCFullYear()}-${pad(day.getUTCMonth() + 1)}-${pad(day.getUTCDate())}`;
  return `${date}T00:00:00+${pad(offset / HOUR_MS)}:00`;
}

/** "09:01": the Berlin time of an ISO timestamp. Not a date: the text as it came. */
export function formatBerlinTime(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  const wall = wallClock(ms);
  return `${pad(wall.getUTCHours())}:${pad(wall.getUTCMinutes())}`;
}

/**
 * "31.10.2026, 09:01" (German) or "31/10/2026, 09:01" (English, day first as in en-GB): the
 * Berlin date and time of an ISO timestamp, for the detail and for a search result from
 * another day.
 */
export function formatBerlinDateTime(iso: string, language: Language): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  const wall = wallClock(ms);
  const separator = language === 'de' ? '.' : '/';
  const date = [pad(wall.getUTCDate()), pad(wall.getUTCMonth() + 1), wall.getUTCFullYear()].join(
    separator,
  );
  return `${date}, ${formatBerlinTime(iso)}`;
}

/** True when the ISO timestamp lies on the same Berlin day as `nowMs`. */
export function isTodayBerlin(iso: string, nowMs: number): boolean {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return false;
  return startOfTodayBerlin(ms) === startOfTodayBerlin(nowMs);
}
