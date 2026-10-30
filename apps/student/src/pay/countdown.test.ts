import { describe, expect, it } from 'vitest';
import { canStartPaying, countdownPhase, formatCountdown } from './countdown';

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

describe('countdownPhase', () => {
  it.each([
    [300, 'running'],
    [61, 'running'],
    // The warning starts at exactly one minute left.
    [60, 'lastMinute'],
    // 10 s is still enough to start the biometric prompt (the rule is "not with < 10 s").
    [10, 'lastMinute'],
    [9, 'tooLate'],
    [1, 'tooLate'],
    [0, 'over'],
    [-3, 'over'],
  ] as const)('%i s → %s', (seconds, expected) => {
    expect(countdownPhase(seconds)).toBe(expected);
  });
});

describe('canStartPaying', () => {
  it('allows paying while there is time, also in the last minute', () => {
    expect(canStartPaying('running')).toBe(true);
    expect(canStartPaying('lastMinute')).toBe(true);
  });

  it('refuses with under 10 s left and after expiry', () => {
    expect(canStartPaying('tooLate')).toBe(false);
    expect(canStartPaying('over')).toBe(false);
  });
});
