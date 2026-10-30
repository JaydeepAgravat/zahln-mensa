import { describe, expect, it } from 'vitest';
import { dark, light, type ColorRole, type ColorRoles } from './m3';

// WCAG 2.x contrast ratio (https://www.w3.org/TR/WCAG21/#dfn-contrast-ratio).
// Relative luminance of an sRGB colour: linearise each channel, then weight it by how bright
// the eye sees it (green most, blue least).
function luminance(hex: string): number {
  const channel = (offset: number): number => {
    const c = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** From 1:1 (same colour) to 21:1 (black on white). */
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

// Every [text, background] pair the apps draw text on. 4.5:1 is WCAG AA for normal-size text.
const TEXT_PAIRS: [ColorRole, ColorRole][] = [
  ['onPrimary', 'primary'],
  ['onPrimaryContainer', 'primaryContainer'],
  ['onSecondary', 'secondary'],
  ['onSecondaryContainer', 'secondaryContainer'],
  ['onSurface', 'surface'],
  ['onSurfaceVariant', 'surface'],
  ['onSurfaceVariant', 'surfaceVariant'],
  ['onSurface', 'surfaceContainer'],
  ['onSurfaceVariant', 'surfaceContainer'],
  ['onSurface', 'surfaceContainerHigh'],
  ['primary', 'surface'],
  ['onError', 'error'],
  ['onErrorContainer', 'errorContainer'],
  ['error', 'surface'],
  ['onSuccess', 'success'],
  ['onSuccessContainer', 'successContainer'],
  ['onWarning', 'warning'],
  ['onWarningContainer', 'warningContainer'],
];

const THEMES: [string, ColorRoles][] = [
  ['light', light],
  ['dark', dark],
];

describe('contrast', () => {
  it('computes the known extremes', () => {
    expect(contrast('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrast('#777777', '#777777')).toBe(1);
  });

  describe.each(THEMES)('%s theme', (_name, theme) => {
    it.each(TEXT_PAIRS)('%s on %s is at least 4.5:1', (text, background) => {
      expect(contrast(theme[text], theme[background])).toBeGreaterThanOrEqual(4.5);
    });

    // 3:1 is WCAG AA for the edges of controls (text field outline, outlined button).
    it('outline on surface is at least 3:1', () => {
      expect(contrast(theme.outline, theme.surface)).toBeGreaterThanOrEqual(3);
    });
  });
});

describe('themes', () => {
  it('light and dark have the same roles', () => {
    expect(Object.keys(dark).sort()).toEqual(Object.keys(light).sort());
  });

  it.each(THEMES)('%s holds only #RRGGBB values', (_name, theme) => {
    for (const value of Object.values(theme)) expect(value).toMatch(/^#[0-9A-F]{6}$/);
  });

  // The values decided on 29 Oct; a change of seed or library must be a visible test change.
  it('keeps the decided light brand values', () => {
    expect(light).toMatchObject({
      primary: '#0856CF',
      primaryContainer: '#DAE2FF',
      surface: '#FEFBFF',
      onSurface: '#1B1B1F',
      success: '#006C4A',
      warning: '#865300',
      error: '#BA1A1A',
    });
  });
});
