import { describe, expect, it } from 'vitest';
import { acceptTypedDate, canGoForward, dateFromParams, formatDayHeading } from './date';

const today = '2026-10-31';
const params = (query: string) => new URLSearchParams(query);

describe('dateFromParams', () => {
  it('takes a valid past day from the URL', () => {
    expect(dateFromParams(params('date=2026-10-28'), today)).toBe('2026-10-28');
  });

  it('takes today itself', () => {
    expect(dateFromParams(params('date=2026-10-31'), today)).toBe(today);
  });

  it('falls back to today without a date', () => {
    expect(dateFromParams(params(''), today)).toBe(today);
    expect(dateFromParams(params('other=1'), today)).toBe(today);
  });

  it('falls back to today for a date that does not exist or is not a date', () => {
    expect(dateFromParams(params('date=2026-13-40'), today)).toBe(today);
    expect(dateFromParams(params('date=2026-02-30'), today)).toBe(today);
    expect(dateFromParams(params('date=31.10.2026'), today)).toBe(today);
    expect(dateFromParams(params('date='), today)).toBe(today);
  });

  it('falls back to today for a day in the future', () => {
    expect(dateFromParams(params('date=2026-11-01'), today)).toBe(today);
    expect(dateFromParams(params('date=2027-01-01'), today)).toBe(today);
  });
});

describe('canGoForward', () => {
  it('until today, not beyond', () => {
    expect(canGoForward('2026-10-30', today)).toBe(true);
    expect(canGoForward('2025-12-31', today)).toBe(true);
    expect(canGoForward(today, today)).toBe(false);
  });
});

describe('formatDayHeading', () => {
  it('in German and English', () => {
    expect(formatDayHeading('2026-10-31', 'de')).toBe('31. Oktober 2026');
    expect(formatDayHeading('2026-10-31', 'en')).toBe('31 October 2026');
  });

  it('keeps the calendar day on both sides of a DST change and at a year end', () => {
    expect(formatDayHeading('2026-10-25', 'en')).toBe('25 October 2026');
    expect(formatDayHeading('2026-03-29', 'en')).toBe('29 March 2026');
    expect(formatDayHeading('2027-01-01', 'de')).toBe('1. Januar 2027');
  });
});

describe('acceptTypedDate', () => {
  it('a real day up to today', () => {
    expect(acceptTypedDate('2026-10-28', today)).toBe('2026-10-28');
    expect(acceptTypedDate(today, today)).toBe(today);
  });

  it('not yet a day: half typed, impossible, or in the future', () => {
    expect(acceptTypedDate('', today)).toBeNull();
    expect(acceptTypedDate('2026-02-30', today)).toBeNull();
    expect(acceptTypedDate('2026-11-01', today)).toBeNull();
  });
});
