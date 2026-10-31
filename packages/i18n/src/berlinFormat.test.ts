import { describe, expect, it } from 'vitest';
import { formatBerlinDateTime, formatBerlinTime } from './berlinFormat';

describe('formatBerlinTime / formatBerlinDateTime', () => {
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
