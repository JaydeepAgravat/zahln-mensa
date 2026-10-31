import { describe, expect, it } from 'vitest';
import { formatCountdown } from './format';

describe('formatCountdown', () => {
  it.each([
    [300, '5:00'],
    [299, '4:59'],
    [61, '1:01'],
    [60, '1:00'],
    [59, '0:59'],
    [9, '0:09'],
    [1, '0:01'],
    [0, '0:00'],
    [600, '10:00'],
  ])('%i s → %s', (seconds, expected) => {
    expect(formatCountdown(seconds)).toBe(expected);
  });

  it('never prints a negative time', () => {
    expect(formatCountdown(-5)).toBe('0:00');
  });

  it('drops a fraction instead of printing it', () => {
    expect(formatCountdown(59.9)).toBe('0:59');
  });
});
