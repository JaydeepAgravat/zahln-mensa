import type { Payment } from '@mensa/api';
import { createI18n } from '@mensa/i18n';
import { describe, expect, it } from 'vitest';
import {
  amountText,
  berlinTimestamp,
  BOM,
  CSV_COLUMNS,
  CSV_DIALECTS,
  csvDocument,
  csvField,
  csvHeader,
  escapeFormula,
  exportFilename,
  paymentRow,
  safeFileNamePart,
} from './csv';

// Real i18next instances with the app's texts: the tests check the words finance will read.
const en = createI18n({ preferredLanguages: ['en'] }).t;
const de = createI18n({ preferredLanguages: ['de'] }).t;

// pay_a041d23932e74e74 as the test server lists it (28 Oct 2026, winter time).
const payment = (change: Partial<Payment> = {}): Payment => ({
  id: 'pay_a041d23932e74e74',
  orderId: 'ord_0fb19712369d78b7',
  status: 'confirmed',
  amountCents: 340,
  currency: 'EUR',
  priceGroup: 'guest',
  mensa: { id: 'mensa_campus', name: 'Mensa am Campus' },
  till: { id: 'till_campus_1', name: 'Kasse 1' },
  payer: { id: 'usr_guest', displayName: 'Test Guest' },
  items: [],
  refundedAmountCents: 150,
  pendingRefundAmountCents: 0,
  refundableAmountCents: 190,
  needsAttention: false,
  attentionReasons: [],
  createdAt: '2026-10-28T11:01:47.123Z',
  updatedAt: '2026-10-28T11:01:49.000Z',
  version: 3,
  ...change,
});

describe('escapeFormula', () => {
  it.each([
    ['=SUM(A1)', "'=SUM(A1)"],
    ["=cmd|' /C calc'!A0", "'=cmd|' /C calc'!A0"],
    ['+49 30 1234', "'+49 30 1234"],
    ['-1', "'-1"],
    ['@x', "'@x"],
    ['\tTab', "'\tTab"],
    ['\rCR', "'\rCR"],
  ])('%j starts like a formula → %j', (text, expected) => {
    expect(escapeFormula(text)).toBe(expected);
  });

  it.each(['pay_a041d23932e74e74', 'Gäste', 'a=b', 'x-1', '', ' =SUM(A1)', "'already"])(
    '%j is left as it is',
    (text) => {
      expect(escapeFormula(text)).toBe(text);
    },
  );
});

describe('csvField', () => {
  it('quotes every field', () => {
    expect(csvField('Kaffee')).toBe('"Kaffee"');
    expect(csvField('')).toBe('""');
  });

  it('doubles quotes inside', () => {
    expect(csvField('Mensa "Nord"')).toBe('"Mensa ""Nord"""');
  });

  it('keeps separators, line breaks and umlauts inside the quotes', () => {
    expect(csvField('a;b,c')).toBe('"a;b,c"');
    expect(csvField('Zeile 1\r\nZeile 2')).toBe('"Zeile 1\r\nZeile 2"');
    expect(csvField('Gäste, Kaffee & Brötchen')).toBe('"Gäste, Kaffee & Brötchen"');
  });

  it('escapes a formula before quoting, quotes included', () => {
    expect(csvField('=HYPERLINK("http://x")')).toBe('"\'=HYPERLINK(""http://x"")"');
    expect(csvField('\t')).toBe('"\'\t"');
  });
});

describe('csvDocument', () => {
  const header = ['id', 'name'];
  const rows = [
    ['1', 'Gäste'],
    ['2', '=1+1'],
  ];

  it('German: BOM, ";" between fields, CRLF after every line', () => {
    expect(csvDocument(header, rows, CSV_DIALECTS.de)).toBe(
      '﻿"id";"name"\r\n"1";"Gäste"\r\n"2";"\'=1+1"\r\n',
    );
  });

  it('English: "," between fields', () => {
    expect(csvDocument(header, rows, CSV_DIALECTS.en)).toBe(
      '﻿"id","name"\r\n"1","Gäste"\r\n"2","\'=1+1"\r\n',
    );
  });

  it('starts with the BOM, which is EF BB BF in UTF-8', () => {
    const text = csvDocument(header, [], CSV_DIALECTS.de);
    expect(text.startsWith(BOM)).toBe(true);
    expect([...new TextEncoder().encode(text).slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  });

  it('with no rows is the header line only', () => {
    expect(csvDocument(header, [], CSV_DIALECTS.en)).toBe('﻿"id","name"\r\n');
  });
});

describe('amountText', () => {
  it.each([
    [340, ',', '3,40'],
    [340, '.', '3.40'],
    [0, ',', '0,00'],
    [5, '.', '0.05'],
    [1000, ',', '10,00'],
    [123456, '.', '1234.56'],
  ] as const)('%i cents with %j → %s', (value, decimal, expected) => {
    expect(amountText(value, decimal)).toBe(expected);
  });

  it('refuses a broken amount instead of writing a wrong number', () => {
    expect(() => amountText(3.4, ',')).toThrow();
    expect(() => amountText(-1, ',')).toThrow();
  });
});

describe('berlinTimestamp', () => {
  it('writes the Berlin wall clock to the second, winter time', () => {
    expect(berlinTimestamp('2026-10-28T11:01:47.123Z')).toBe('2026-10-28 12:01:47');
  });

  it('summer time, and a UTC evening that is already the next Berlin day', () => {
    expect(berlinTimestamp('2026-07-15T22:30:00Z')).toBe('2026-07-16 00:30:00');
  });

  it('either side of the change on 25 Oct 2026 (01:00 UTC)', () => {
    expect(berlinTimestamp('2026-10-25T00:59:59Z')).toBe('2026-10-25 02:59:59');
    expect(berlinTimestamp('2026-10-25T01:00:00Z')).toBe('2026-10-25 02:00:00');
  });

  it('leaves text that is not a time as it came', () => {
    expect(berlinTimestamp('soon')).toBe('soon');
  });
});

describe('csvHeader', () => {
  it('has one word per column, in both languages', () => {
    expect(csvHeader(en)).toHaveLength(CSV_COLUMNS.length);
    expect(csvHeader(en)[0]).toBe('Payment ID');
    expect(csvHeader(de)[0]).toBe('Zahlungs-ID');
    expect(csvHeader(de)).toContain('Währung');
    // No key fell through untranslated.
    for (const word of [...csvHeader(en), ...csvHeader(de)]) {
      expect(word).not.toMatch(/^dashboard\./);
    }
  });
});

describe('paymentRow', () => {
  it('English: every column in order', () => {
    expect(paymentRow(payment(), 'en', en)).toEqual([
      'pay_a041d23932e74e74',
      '2026-10-28 12:01:47',
      '2026-10-28 12:01:49',
      'Confirmed',
      'Mensa am Campus',
      'Kasse 1',
      'usr_guest',
      'Test Guest',
      'Guest',
      '3.40',
      '1.50',
      '0.00',
      '1.90',
      'EUR',
      'no',
      '',
      'ord_0fb19712369d78b7',
      '3',
    ]);
  });

  it('German: translated words and decimal commas, no currency sign', () => {
    const row = paymentRow(payment(), 'de', de);
    expect(row[3]).toBe('Bestätigt');
    expect(row[8]).toBe('Gäste');
    expect(row.slice(9, 14)).toEqual(['3,40', '1,50', '0,00', '1,90', 'EUR']);
    expect(row[14]).toBe('nein');
  });

  it('attention: yes, and the reasons in words with "|" between them', () => {
    const flagged = payment({
      needsAttention: true,
      attentionReasons: ['pending_too_long', 'refund_failed'],
    });
    expect(paymentRow(flagged, 'en', en).slice(14, 16)).toEqual([
      'yes',
      'Pending too long | Refund failed',
    ]);
    expect(paymentRow(flagged, 'de', de).slice(14, 16)).toEqual([
      'ja',
      'Zu lange ausstehend | Erstattung fehlgeschlagen',
    ]);
  });

  it('a payer name that looks like a formula is escaped in the file', () => {
    const evil = payment({ payer: { id: 'usr_x', displayName: "=cmd|' /C calc'!A0" } });
    const text = csvDocument(csvHeader(en), [paymentRow(evil, 'en', en)], CSV_DIALECTS.en);
    expect(text).toContain("\"'=cmd|' /C calc'!A0\"");
  });

  it('refuses a broken amount (the export then fails instead of lying)', () => {
    expect(() => paymentRow(payment({ amountCents: 3.4 }), 'en', en)).toThrow();
  });
});

describe('exportFilename', () => {
  // 31 Oct 2026, 09:00 in Berlin.
  const now = Date.parse('2026-10-31T08:00:00Z');

  it('a range: its two days', () => {
    expect(exportFilename({ from: '2026-10-28', to: '2026-10-28' }, now)).toBe(
      'mensa-payments_2026-10-28_2026-10-28.csv',
    );
  });

  it('only from: up to today', () => {
    expect(exportFilename({ from: '2026-10-28', to: '' }, now)).toBe(
      'mensa-payments_2026-10-28_2026-10-31.csv',
    );
  });

  it('only to: "until"', () => {
    expect(exportFilename({ from: '', to: '2026-10-28' }, now)).toBe(
      'mensa-payments_until_2026-10-28.csv',
    );
  });

  it('no dates: the Berlin day of the export, also just after midnight', () => {
    expect(exportFilename({ from: '', to: '' }, now)).toBe('mensa-payments_2026-10-31.csv');
    // 23:30 UTC on 31 Oct is 00:30 on 1 Nov in Berlin.
    expect(exportFilename({ from: '', to: '' }, Date.parse('2026-10-31T23:30:00Z'))).toBe(
      'mensa-payments_2026-11-01.csv',
    );
  });

  it('ignores dates that are not dates, so no URL text reaches the name', () => {
    expect(exportFilename({ from: '../../etc/passwd', to: '2026-13-45' }, now)).toBe(
      'mensa-payments_2026-10-31.csv',
    );
  });

  it('safeFileNamePart keeps only a-z, 0-9, _ and -', () => {
    expect(safeFileNamePart('../Gäste/<x>.csv')).toBe('---g-ste--x--csv');
    expect(safeFileNamePart('2026-10-28')).toBe('2026-10-28');
  });
});
