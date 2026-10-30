import { describe, expect, it } from 'vitest';
import { formatDateTime } from './dateTime';

// Loose on purpose: the exact text depends on the time zone of the machine and on the ICU
// version (Node and Hermes differ in small ways, e.g. "Oct" vs "Oct."). Midday UTC keeps the
// date the same in every time zone from UTC-11 to UTC+11.
const MIDDAY = '2026-10-30T12:00:00.000Z';

describe('formatDateTime', () => {
  it('writes German dates with the day first and a German month', () => {
    const text = formatDateTime(MIDDAY, 'de');
    expect(text).toContain('30');
    expect(text).toContain('2026');
    expect(text).toMatch(/Okt|10\./);
  });

  it('writes English dates with the day first and an English month', () => {
    const text = formatDateTime(MIDDAY, 'en');
    expect(text).toMatch(/^30 Oct/);
    expect(text).toContain('2026');
  });

  it('includes the time', () => {
    expect(formatDateTime(MIDDAY, 'en')).toMatch(/\d{2}:\d{2}/);
  });

  it('gives back a value that is not a date as it is', () => {
    expect(formatDateTime('not a date', 'de')).toBe('not a date');
  });
});
