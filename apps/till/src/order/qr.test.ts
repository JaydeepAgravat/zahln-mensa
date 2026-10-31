import { describe, expect, it } from 'vitest';
import { modulesOf, QR_CODE_SIZE, QUIET_ZONE_MODULES, quietZoneFor } from './qr';

describe('modulesOf', () => {
  it('is 21 for version 1, 29 for version 3, 177 for version 40', () => {
    expect(modulesOf(1)).toBe(21);
    expect(modulesOf(3)).toBe(29);
    expect(modulesOf(40)).toBe(177);
  });
});

describe('quietZoneFor', () => {
  it('is 69 dp for the 360 dp code', () => {
    expect(quietZoneFor(QR_CODE_SIZE)).toBe(69);
  });

  it('is at least 4 modules wide for every QR version', () => {
    for (let version = 1; version <= 40; version += 1) {
      const moduleSize = QR_CODE_SIZE / modulesOf(version);
      expect(quietZoneFor(QR_CODE_SIZE) / moduleSize).toBeGreaterThanOrEqual(QUIET_ZONE_MODULES);
    }
  });
});
