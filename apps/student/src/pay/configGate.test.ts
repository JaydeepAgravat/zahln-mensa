import { describe, expect, it } from 'vitest';
import { compareVersions, configGate } from './configGate';

describe('compareVersions', () => {
  it.each([
    ['1.0.0', '1.0.0', 0],
    ['1.0.1', '1.0.0', 1],
    ['1.0.0', '1.0.1', -1],
    ['2.0.0', '1.99.99', 1],
    // Numbers, not text: as text "1.10.0" < "1.9.0".
    ['1.10.0', '1.9.0', 1],
    ['1.9.0', '1.10.0', -1],
    // A missing part counts as 0.
    ['1.0.0', '1.0', 0],
    ['1.0', '1.0.1', -1],
    ['1', '1.0.0', 0],
    // Non-numeric parts: only the leading digits count.
    ['1.2.3-beta', '1.2.3', 0],
    ['1.2.x', '1.2.0', 0],
    ['x', '0.0.1', -1],
    // Whitespace around the value is ignored.
    [' 1.2.0 ', '1.2', 0],
  ] as const)('%s vs %s → %i', (a, b, expected) => {
    expect(compareVersions(a, b)).toBe(expected);
  });
});

describe('configGate', () => {
  it('is unknown without a config (loading or failed)', () => {
    expect(configGate(undefined, '1.0.0')).toBe('unknown');
  });

  it('is ok for the same version with payments on', () => {
    expect(configGate({ minAppVersion: '1.0.0', paymentsEnabled: true }, '1.0.0')).toBe('ok');
  });

  it('is ok for a newer app', () => {
    expect(configGate({ minAppVersion: '1.0.0', paymentsEnabled: true }, '1.2.0')).toBe('ok');
  });

  it('requires an update for an older app', () => {
    expect(configGate({ minAppVersion: '1.10.0', paymentsEnabled: true }, '1.9.5')).toBe(
      'updateRequired',
    );
  });

  it('says paused when the kill switch is on', () => {
    expect(configGate({ minAppVersion: '1.0.0', paymentsEnabled: false }, '1.0.0')).toBe(
      'paymentsDisabled',
    );
  });

  it('puts the update first when both apply (paying would not work even once resumed)', () => {
    expect(configGate({ minAppVersion: '2.0.0', paymentsEnabled: false }, '1.0.0')).toBe(
      'updateRequired',
    );
  });
});
