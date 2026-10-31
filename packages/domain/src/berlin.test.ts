import { describe, expect, it } from 'vitest';
import {
  berlinDate,
  berlinOffsetMs,
  berlinWallClock,
  isTodayBerlin,
  isValidDate,
  shiftBerlinDate,
  startOfBerlinDay,
  startOfTodayBerlin,
} from './berlin';

const at = (iso: string) => Date.parse(iso);
const HOUR = 3_600_000;

describe('berlinOffsetMs', () => {
  it('is +1 h in winter and +2 h in summer', () => {
    expect(berlinOffsetMs(at('2026-01-15T12:00:00Z'))).toBe(HOUR);
    expect(berlinOffsetMs(at('2026-07-15T12:00:00Z'))).toBe(2 * HOUR);
  });

  it('switches at 01:00 UTC on the last Sunday of March and of October (2026: 29 Mar, 25 Oct)', () => {
    expect(berlinOffsetMs(at('2026-03-29T00:59:59Z'))).toBe(HOUR);
    expect(berlinOffsetMs(at('2026-03-29T01:00:00Z'))).toBe(2 * HOUR);
    expect(berlinOffsetMs(at('2026-10-25T00:59:59Z'))).toBe(2 * HOUR);
    expect(berlinOffsetMs(at('2026-10-25T01:00:00Z'))).toBe(HOUR);
  });
});

describe('startOfTodayBerlin', () => {
  it('today, 31 Oct 2026, after the change: midnight at +01:00', () => {
    expect(startOfTodayBerlin(at('2026-10-31T08:14:00Z'))).toBe('2026-10-31T00:00:00+01:00');
  });

  it('in summer: midnight at +02:00', () => {
    expect(startOfTodayBerlin(at('2026-07-15T10:00:00Z'))).toBe('2026-07-15T00:00:00+02:00');
  });

  it('the midnight edge in winter: 22:59:59 UTC is still the day before, 23:00 the new day', () => {
    expect(startOfTodayBerlin(at('2026-10-30T22:59:59Z'))).toBe('2026-10-30T00:00:00+01:00');
    expect(startOfTodayBerlin(at('2026-10-30T23:00:00Z'))).toBe('2026-10-31T00:00:00+01:00');
  });

  it('the midnight edge in summer: 21:59:59 UTC is the day before, 22:00 the new day', () => {
    expect(startOfTodayBerlin(at('2026-07-14T21:59:59Z'))).toBe('2026-07-14T00:00:00+02:00');
    expect(startOfTodayBerlin(at('2026-07-14T22:00:00Z'))).toBe('2026-07-15T00:00:00+02:00');
  });

  it('on the day of a change, midnight keeps the offset of the night before', () => {
    // 25 Oct 2026: midnight was still summer time; the clocks went back at 03:00.
    expect(startOfTodayBerlin(at('2026-10-25T12:00:00Z'))).toBe('2026-10-25T00:00:00+02:00');
    // 29 Mar 2026: midnight was still winter time; the clocks went forward at 02:00.
    expect(startOfTodayBerlin(at('2026-03-29T12:00:00Z'))).toBe('2026-03-29T00:00:00+01:00');
  });

  it('names an instant that really is Berlin midnight', () => {
    const now = at('2026-10-31T08:14:00Z');
    expect(new Date(startOfTodayBerlin(now)).toISOString()).toBe('2026-10-30T23:00:00.000Z');
  });

  it('across a year end', () => {
    expect(startOfTodayBerlin(at('2026-12-31T23:30:00Z'))).toBe('2027-01-01T00:00:00+01:00');
  });
});

describe('startOfBerlinDay', () => {
  it('a summer day starts at +02:00, a winter day at +01:00', () => {
    expect(startOfBerlinDay('2026-07-15')).toBe('2026-07-15T00:00:00+02:00');
    // Summer time ended on Sunday 25 Oct 2026, so 28 and 29 Oct are both winter days.
    expect(startOfBerlinDay('2026-10-28')).toBe('2026-10-28T00:00:00+01:00');
    expect(startOfBerlinDay('2026-10-29')).toBe('2026-10-29T00:00:00+01:00');
  });

  it('names instants that really are Berlin midnight', () => {
    expect(new Date(startOfBerlinDay('2026-07-15')).toISOString()).toBe('2026-07-14T22:00:00.000Z');
    expect(new Date(startOfBerlinDay('2026-10-28')).toISOString()).toBe('2026-10-27T23:00:00.000Z');
  });

  it('on the day of a change, midnight keeps the offset of the night before', () => {
    expect(startOfBerlinDay('2026-10-25')).toBe('2026-10-25T00:00:00+02:00');
    expect(startOfBerlinDay('2026-10-26')).toBe('2026-10-26T00:00:00+01:00');
    expect(startOfBerlinDay('2026-03-29')).toBe('2026-03-29T00:00:00+01:00');
    expect(startOfBerlinDay('2026-03-30')).toBe('2026-03-30T00:00:00+02:00');
  });

  it('a DST day is 25 or 23 hours from its start to the next', () => {
    const hours = (from: string, to: string) =>
      (Date.parse(startOfBerlinDay(to)) - Date.parse(startOfBerlinDay(from))) / HOUR;
    expect(hours('2026-10-25', '2026-10-26')).toBe(25);
    expect(hours('2026-03-29', '2026-03-30')).toBe(23);
    expect(hours('2026-10-28', '2026-10-29')).toBe(24);
  });

  it('agrees with startOfTodayBerlin', () => {
    const now = at('2026-07-15T10:00:00Z');
    expect(startOfBerlinDay(berlinDate(now))).toBe(startOfTodayBerlin(now));
  });

  it('throws on an invalid date', () => {
    expect(() => startOfBerlinDay('2026-02-30')).toThrow('Not a valid date');
  });
});

describe('isTodayBerlin', () => {
  const now = at('2026-10-31T08:14:00Z');

  it('from Berlin midnight on', () => {
    expect(isTodayBerlin('2026-10-30T23:00:00Z', now)).toBe(true);
    expect(isTodayBerlin('2026-10-30T22:59:59Z', now)).toBe(false);
    expect(isTodayBerlin('not a date', now)).toBe(false);
  });
});

describe('berlinWallClock', () => {
  it('carries the Berlin fields in its UTC fields', () => {
    const wall = berlinWallClock(at('2026-10-31T08:14:00Z'));
    expect(wall.getUTCHours()).toBe(9);
    expect(wall.getUTCMinutes()).toBe(14);
  });
});

describe('berlinDate', () => {
  it('today, 31 Oct 2026', () => {
    expect(berlinDate(at('2026-10-31T08:14:00Z'))).toBe('2026-10-31');
  });

  it('the midnight edge in winter: 22:59:59 UTC is the day before, 23:00 the new day', () => {
    expect(berlinDate(at('2026-10-30T22:59:59Z'))).toBe('2026-10-30');
    expect(berlinDate(at('2026-10-30T23:00:00Z'))).toBe('2026-10-31');
  });

  it('the midnight edge in summer: 21:59:59 UTC is the day before, 22:00 the new day', () => {
    expect(berlinDate(at('2026-07-14T21:59:59Z'))).toBe('2026-07-14');
    expect(berlinDate(at('2026-07-14T22:00:00Z'))).toBe('2026-07-15');
  });

  it('on 25 Oct 2026 the 02:30 wall time happens twice, and both are the same day', () => {
    // 00:30 UTC is 02:30 CEST (before the change), 01:30 UTC is 02:30 CET (after it).
    expect(berlinWallClock(at('2026-10-25T00:30:00Z')).getUTCHours()).toBe(2);
    expect(berlinWallClock(at('2026-10-25T01:30:00Z')).getUTCHours()).toBe(2);
    expect(berlinDate(at('2026-10-25T00:30:00Z'))).toBe('2026-10-25');
    expect(berlinDate(at('2026-10-25T01:30:00Z'))).toBe('2026-10-25');
    // The day of the change has 25 hours: it ends at 23:00 UTC, not 22:00.
    expect(berlinDate(at('2026-10-25T22:59:59Z'))).toBe('2026-10-25');
    expect(berlinDate(at('2026-10-25T23:00:00Z'))).toBe('2026-10-26');
  });

  it('on 29 Mar 2026 (23 hours) the day starts at 23:00 UTC and ends at 22:00 UTC', () => {
    expect(berlinDate(at('2026-03-28T22:59:59Z'))).toBe('2026-03-28');
    expect(berlinDate(at('2026-03-28T23:00:00Z'))).toBe('2026-03-29');
    expect(berlinDate(at('2026-03-29T21:59:59Z'))).toBe('2026-03-29');
    expect(berlinDate(at('2026-03-29T22:00:00Z'))).toBe('2026-03-30');
  });

  it('across a year end: 23:00 UTC on 31 Dec is already 1 Jan in Berlin', () => {
    expect(berlinDate(at('2026-12-31T22:59:59Z'))).toBe('2026-12-31');
    expect(berlinDate(at('2026-12-31T23:00:00Z'))).toBe('2027-01-01');
  });
});

describe('isValidDate', () => {
  it('takes real dates written YYYY-MM-DD', () => {
    expect(isValidDate('2026-10-31')).toBe(true);
    expect(isValidDate('2028-02-29')).toBe(true);
  });

  it('refuses impossible dates and other formats', () => {
    for (const text of [
      '2026-13-40',
      '2026-02-29',
      '2026-04-31',
      '2026-00-10',
      '2026-10-00',
      '31.10.2026',
      '2026-1-5',
      '2026-10-31T00:00',
      '',
    ]) {
      expect(isValidDate(text), text).toBe(false);
    }
  });
});

describe('shiftBerlinDate', () => {
  it('goes one day back and forward', () => {
    expect(shiftBerlinDate('2026-10-31', -1)).toBe('2026-10-30');
    expect(shiftBerlinDate('2026-10-30', 1)).toBe('2026-10-31');
  });

  it('across a month, a year end and a leap day', () => {
    expect(shiftBerlinDate('2026-10-31', 1)).toBe('2026-11-01');
    expect(shiftBerlinDate('2026-12-31', 1)).toBe('2027-01-01');
    expect(shiftBerlinDate('2027-01-01', -1)).toBe('2026-12-31');
    expect(shiftBerlinDate('2028-03-01', -1)).toBe('2028-02-29');
  });

  it('a DST day is still one calendar day (not 24 hours)', () => {
    expect(shiftBerlinDate('2026-10-25', 1)).toBe('2026-10-26');
    expect(shiftBerlinDate('2026-03-29', -1)).toBe('2026-03-28');
  });

  it('throws on an invalid date', () => {
    expect(() => shiftBerlinDate('2026-13-40', 1)).toThrow('Not a valid date');
  });
});
