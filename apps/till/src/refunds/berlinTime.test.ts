import { describe, expect, it } from 'vitest';
import {
  berlinOffsetMs,
  formatBerlinDateTime,
  formatBerlinTime,
  isTodayBerlin,
  startOfTodayBerlin,
} from './berlinTime';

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

describe('formatting', () => {
  it('shows Berlin time, whatever the device zone', () => {
    expect(formatBerlinTime('2026-10-31T08:01:47.739Z')).toBe('09:01');
    expect(formatBerlinTime('2026-07-15T08:01:00Z')).toBe('10:01');
  });

  it('dates in each language, day first', () => {
    expect(formatBerlinDateTime('2026-10-30T23:30:00Z', 'de')).toBe('31.10.2026, 00:30');
    expect(formatBerlinDateTime('2026-10-30T23:30:00Z', 'en')).toBe('31/10/2026, 00:30');
  });

  it('gives back text that is not a date as it is', () => {
    expect(formatBerlinTime('soon')).toBe('soon');
    expect(formatBerlinDateTime('soon', 'de')).toBe('soon');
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
