import { describe, expect, it } from 'vitest';
import { canStartPaying, countdownPhase } from './countdown';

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
