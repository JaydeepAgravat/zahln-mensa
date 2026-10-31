import type { MenuItem } from '@mensa/api';
import { cents } from '@mensa/domain';
import { createI18n } from '@mensa/i18n';
import { describe, expect, it } from 'vitest';
import type { RefundRow } from '../refunds/list';
import { countdownLabel, menuRowLabel, refundRowLabel, totalsLabel } from './labels';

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

describe('countdownLabel', () => {
  it('says the nearest whole minute while more than a minute is left', () => {
    expect(countdownLabel(299, en)).toBe('About 5 minutes left to pay');
    expect(countdownLabel(90, en)).toBe('About 2 minutes left to pay');
    expect(countdownLabel(299, de)).toBe('Noch etwa 5 Minuten zum Bezahlen');
  });

  it('uses the singular for one minute', () => {
    expect(countdownLabel(61, en)).toBe('About 1 minute left to pay');
    expect(countdownLabel(89, de)).toBe('Noch etwa 1 Minute zum Bezahlen');
  });

  it('says "less than a minute" for the last 60 seconds', () => {
    expect(countdownLabel(60, en)).toBe('Less than a minute left to pay');
    expect(countdownLabel(5, de)).toBe('Weniger als eine Minute zum Bezahlen');
  });
});

describe('refundRowLabel', () => {
  const now = Date.parse('2026-10-31T09:30:00Z');
  const row: RefundRow = {
    id: 'pay_1',
    status: 'confirmed',
    amountCents: cents(600),
    priceGroup: 'guest',
    payerName: 'Test Guest',
    refundedAmountCents: cents(0),
    pendingRefundAmountCents: cents(0),
    createdAt: '2026-10-31T08:01:47.739Z',
    version: 2,
  };

  it("today's payment: Berlin time, group, payer, amount", () => {
    expect(refundRowLabel(row, en, 'en', now)).toBe('09:01, Guest, Test Guest, €6.00');
  });

  it('adds what was refunded and a pending refund, in German', () => {
    const partly = {
      ...row,
      refundedAmountCents: cents(150),
      pendingRefundAmountCents: cents(450),
    };
    expect(refundRowLabel(partly, de, 'de', now)).toBe(
      `09:01, Gäste, Test Guest, 6,00${NBSP}€, 1,50${NBSP}€ erstattet, eine Erstattung läuft`,
    );
  });

  it('an older or pending search result says its date and its status', () => {
    const old = { ...row, status: 'pending' as const, createdAt: '2026-10-28T12:52:04.446Z' };
    expect(refundRowLabel(old, en, 'en', now)).toBe(
      'Pending, 28/10/2026, 13:52, Guest, Test Guest, €6.00',
    );
  });
});
