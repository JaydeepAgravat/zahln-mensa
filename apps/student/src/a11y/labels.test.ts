import { cents, formatCents } from '@mensa/domain';
import { createI18n } from '@mensa/i18n';
import { describe, expect, it } from 'vitest';
import { formatDateTime } from '../format/dateTime';
import type { HistoryRow } from '../history/pages';
import {
  countdownAccessibilityLabel,
  itemAccessibilityLabel,
  priceAccessibilityLabel,
  rowAccessibilityLabel,
} from './labels';

// A real i18next instance with the app's own texts, not a fake t(): the test then checks the
// sentences a screen reader will actually say, in both languages.
const en = createI18n({ preferredLanguages: ['en'] }).t;
const de = createI18n({ preferredLanguages: ['de'] }).t;

const CREATED = '2026-10-30T12:00:00.000Z';
const row = (status: HistoryRow['status']): HistoryRow => ({
  id: 'pay_1',
  status,
  amountCents: cents(820),
  createdAt: CREATED,
  version: 2,
  mensa: { name: 'Mensa am Campus' },
  needsAttention: false,
});

describe('rowAccessibilityLabel', () => {
  it('says status, amount, mensa and date in one sentence (English)', () => {
    expect(rowAccessibilityLabel(row('confirmed'), en, 'en')).toBe(
      `Confirmed, €8.20, Mensa am Campus, ${formatDateTime(CREATED, 'en')}`,
    );
  });

  it('uses the German status word and money format in German', () => {
    expect(rowAccessibilityLabel(row('declined'), de, 'de')).toBe(
      `Abgelehnt, ${formatCents(cents(820), 'de')}, Mensa am Campus, ${formatDateTime(CREATED, 'de')}`,
    );
  });

  it('starts with "Pending" for a payment still being checked, never with a final word', () => {
    expect(rowAccessibilityLabel(row('pending'), en, 'en')).toMatch(/^Pending, /);
    expect(rowAccessibilityLabel(row('pending'), de, 'de')).toMatch(/^Ausstehend, /);
  });
});

describe('priceAccessibilityLabel', () => {
  it('names the price group', () => {
    expect(priceAccessibilityLabel('€8.20', 'Student', en)).toBe('Your price, Student, €8.20');
    expect(priceAccessibilityLabel('8,20 €', 'Studierende', de)).toBe(
      'Dein Preis, Studierende, 8,20 €',
    );
  });

  it('leaves the group out when the order has none (no empty ", ,")', () => {
    expect(priceAccessibilityLabel('€8.20', '', en)).toBe('Your price, €8.20');
    expect(priceAccessibilityLabel('8,20 €', '', de)).toBe('Dein Preis, 8,20 €');
  });
});

describe('itemAccessibilityLabel', () => {
  it('says "times" instead of the × sign', () => {
    expect(itemAccessibilityLabel(2, 'Vegetarian dish of the day', en)).toBe(
      '2 times Vegetarian dish of the day',
    );
    expect(itemAccessibilityLabel(2, 'Vegetarisches Tagesgericht', de)).toBe(
      '2-mal Vegetarisches Tagesgericht',
    );
  });

  it('says no "times" for a single item', () => {
    expect(itemAccessibilityLabel(1, 'Soup', en)).toBe('1 Soup');
    expect(itemAccessibilityLabel(1, 'Suppe', de)).toBe('1 Suppe');
  });
});

describe('countdownAccessibilityLabel', () => {
  it('counts whole minutes, rounded up, while more than a minute is left', () => {
    expect(countdownAccessibilityLabel(297, en)).toBe('Time left to pay: about 5 minutes');
    expect(countdownAccessibilityLabel(61, en)).toBe('Time left to pay: about 2 minutes');
    expect(countdownAccessibilityLabel(297, de)).toBe('Zeit zum Bezahlen: noch etwa 5 Minuten');
  });

  it('stays the same for every second of the same minute (no chatter)', () => {
    const labels = new Set([240, 239, 200, 181].map((s) => countdownAccessibilityLabel(s, en)));
    expect(labels.size).toBe(1);
  });

  it('says "less than a minute" for the last 60 seconds', () => {
    expect(countdownAccessibilityLabel(60, en)).toBe('Time left to pay: less than a minute');
    expect(countdownAccessibilityLabel(5, de)).toBe('Zeit zum Bezahlen: weniger als eine Minute');
  });
});
