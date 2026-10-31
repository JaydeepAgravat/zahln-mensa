import type { MenuItem } from '@mensa/api';
import { cents } from '@mensa/domain';
import { createI18n } from '@mensa/i18n';
import { describe, expect, it } from 'vitest';
import { menuRowLabel, totalsLabel } from './labels';

// A real i18next instance with the app's own texts, not a fake t(): the test then checks the
// sentences a screen reader will actually say, in both languages.
const en = createI18n({ preferredLanguages: ['en'] }).t;
const de = createI18n({ preferredLanguages: ['de'] }).t;

const coffee: MenuItem = {
  id: 'item_campus_coffee',
  name: { de: 'Kaffee', en: 'Coffee' },
  prices: { student: 110, staff: 140, guest: 170 },
};

// German money has a non-breaking space before the € (U+00A0), as formatCents writes it.
const NBSP = ' ';

describe('menuRowLabel', () => {
  it('reads name, the three prices with their groups, and "add" (English)', () => {
    expect(menuRowLabel(coffee, en, 'en')).toBe(
      'Coffee, Student €1.10, Staff €1.40, Guest €1.70, add',
    );
  });

  it('uses the German name, group names and money format in German', () => {
    expect(menuRowLabel(coffee, de, 'de')).toBe(
      `Kaffee, Studierende 1,10${NBSP}€, Bedienstete 1,40${NBSP}€, Gäste 1,70${NBSP}€, hinzufügen`,
    );
  });
});

describe('totalsLabel', () => {
  const sums = { student: cents(470), staff: cents(700), guest: cents(900) };

  it('reads all three totals in one sentence', () => {
    expect(totalsLabel(sums, en, 'en')).toBe('Total: Student €4.70, Staff €7.00, Guest €9.00');
  });

  it('in German', () => {
    expect(totalsLabel(sums, de, 'de')).toBe(
      `Summe: Studierende 4,70${NBSP}€, Bedienstete 7,00${NBSP}€, Gäste 9,00${NBSP}€`,
    );
  });
});
