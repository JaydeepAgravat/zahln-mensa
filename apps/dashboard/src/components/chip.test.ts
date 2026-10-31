import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { toneRoles, type StatusTone } from '@mensa/tokens';
import { describe, expect, it } from 'vitest';
import { chipColors, colorVar } from './chip';

// The generated stylesheet the dashboard loads (main.tsx imports '@mensa/tokens/m3.css').
const css = readFileSync(createRequire(import.meta.url).resolve('@mensa/tokens/m3.css'), 'utf8');

describe('chip colours', () => {
  it('writes a colour role as its custom property', () => {
    expect(colorVar('warningContainer')).toBe('--md-sys-color-warning-container');
    expect(colorVar('onErrorContainer')).toBe('--md-sys-color-on-error-container');
  });

  it.each(Object.keys(toneRoles) as StatusTone[])('%s uses properties m3.css defines', (tone) => {
    const { background, color } = chipColors(tone);
    for (const value of [background, color]) {
      const name = /^var\((--[a-z-]+)\)$/.exec(value)?.[1];
      expect(name).toBeDefined();
      expect(css).toContain(`${name}:`);
    }
  });
});
