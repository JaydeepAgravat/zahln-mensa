// Time in Europe/Berlin, the mensa's own clock: where a business day starts and ends. The till
// uses it for "today" in the refunds list, the dashboard for the day of the daily totals. Pure,
// so Vitest checks both sides of a DST change to the second.
//
// Why here and not in an app: the till and the dashboard need the same day boundary, and two
// copies would drift. The formatting half (times and dates as text, in a language) lives in
// @mensa/i18n (berlinFormat.ts), because @mensa/i18n depends on @mensa/domain and never the
// reverse: this file knows nothing about languages.
//
// Why not the device's time zone: an emulator (and a till or office PC set up by someone
// abroad) may run on UTC, and then "today" would start at 01:00 or 02:00 Berlin time, hiding
// the first hour of sales. Why not Intl's `timeZone: 'Europe/Berlin'`: it would work on Hermes
// today, but the rule is short and fixed by EU law (summer time from the last Sunday of March
// to the last Sunday of October, switching at 01:00 UTC), and as plain arithmetic it is exact,
// has no dependency on the engine's time-zone data, and can be tested to the second.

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

/**
 * Berlin wall-clock time as a Date whose UTC fields ARE the Berlin fields: getUTCHours() is
 * the hour on a Berlin clock. Only for reading the fields (formatting, the date); the Date
 * does not name the real instant.
 */
export function berlinWallClock(utcMs: number): Date {
  return new Date(utcMs + berlinOffsetMs(utcMs));
}

const pad = (n: number) => String(n).padStart(2, '0');

/** "2026-10-31" from a Date's UTC fields. */
function isoDate(utcFields: Date): string {
  return `${utcFields.getUTCFullYear()}-${pad(utcFields.getUTCMonth() + 1)}-${pad(utcFields.getUTCDate())}`;
}

/**
 * The Berlin calendar day at the instant `nowMs`, as "YYYY-MM-DD": what
 * `GET /reports/daily-totals?date=` takes. `nowMs` is server time (serverClock.now()), so a
 * PC clock that is off cannot move the day. 22:59:59 UTC on 30 Oct 2026 is still "2026-10-30"
 * in Berlin; 23:00:00 UTC is "2026-10-31".
 */
export function berlinDate(nowMs: number): string {
  return isoDate(berlinWallClock(nowMs));
}

/**
 * The instant today began in Berlin, as ISO 8601 with Berlin's offset at that moment:
 * "2026-10-31T00:00:00+01:00". The API's `from` filter takes it as it is ("created at or
 * after"). `nowMs` is server time (serverClock.now()), so a tablet clock that is off cannot
 * move the day.
 */
export function startOfTodayBerlin(nowMs: number): string {
  return startOfBerlinDay(berlinDate(nowMs));
}

/**
 * The instant the Berlin calendar day `date` ("YYYY-MM-DD") began, as ISO 8601 with Berlin's
 * offset at that moment: "2026-07-15" → "2026-07-15T00:00:00+02:00" (summer time),
 * "2026-10-28" → "2026-10-28T00:00:00+01:00" (winter time since Sunday 25 Oct). The
 * dashboard's payment search turns its from/to days into the API's `from`/`to` with it.
 *
 * Midnight never falls inside a change (Berlin switches at 02:00 and 03:00 local time), so
 * exactly one of the two offsets gives back midnight; the check below picks it. On the day of
 * a change, midnight still has the offset of the day before (e.g. +02:00 on 25 Oct 2026).
 * Throws on an invalid date, which callers have already ruled out with isValidDate.
 */
export function startOfBerlinDay(date: string): string {
  if (!isValidDate(date)) throw new Error(`Not a valid date: ${date}`);
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  // The day's 00:00 on the Berlin wall clock, counted as if it were UTC.
  const midnightWall = Date.UTC(year, month - 1, day);
  // The real instant: wall time minus the offset that is in force at that instant. In winter
  // it is midnightWall - 1 h; if that instant is in summer time, the offset is 2 h instead.
  const winter = midnightWall - HOUR_MS;
  const offset = berlinOffsetMs(winter) === HOUR_MS ? HOUR_MS : 2 * HOUR_MS;
  return `${date}T00:00:00+${pad(offset / HOUR_MS)}:00`;
}

/** True when the ISO timestamp lies on the same Berlin day as `nowMs`. */
export function isTodayBerlin(iso: string, nowMs: number): boolean {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return false;
  return berlinDate(ms) === berlinDate(nowMs);
}

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * True for a real calendar date written "YYYY-MM-DD" ("2026-02-28"), false for anything else
 * ("2026-13-40", "2026-02-30", "31.10.2026", ""). The dashboard reads the date from the URL,
 * where anyone can type anything.
 */
export function isValidDate(text: string): boolean {
  const match = DATE.exec(text);
  if (match === null) return false;
  const [, year, month, day] = match.map(Number) as [number, number, number, number];
  if (month < 1 || month > 12 || day < 1) return false;
  // Date.UTC rolls 30 Feb over into March; a real date comes back with the same fields.
  return isoDate(new Date(Date.UTC(year, month - 1, day))) === text;
}

/**
 * The calendar day `days` after `date` ("YYYY-MM-DD"; negative goes back): the dashboard's
 * "Previous day" and "Next day". Calendar arithmetic, not "add 24 hours": the day of a DST
 * change has 23 or 25 hours, and a date has no time of day anyway. Throws on an invalid date,
 * which callers have already ruled out with isValidDate.
 */
export function shiftBerlinDate(date: string, days: number): string {
  if (!isValidDate(date)) throw new Error(`Not a valid date: ${date}`);
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  // Date.UTC rolls 32 Dec over into 1 Jan of the next year, and 0 Mar back to 28/29 Feb.
  return isoDate(new Date(Date.UTC(year, month - 1, day + days)));
}
