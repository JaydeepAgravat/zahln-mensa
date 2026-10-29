import { describe, expect, it } from 'vitest';

import {
  addCents,
  cents,
  compareCents,
  formatCents,
  isZero,
  parseMoneyInput,
  subCents,
  type Cents,
} from './money';

describe('cents', () => {
  it('accepts zero and positive whole numbers', () => {
    expect(cents(0)).toBe(0);
    expect(cents(340)).toBe(340);
    expect(cents(Number.MAX_SAFE_INTEGER)).toBe(Number.MAX_SAFE_INTEGER);
  });

  it.each([3.4, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])('rejects %s', (value) => {
    expect(() => cents(value)).toThrow('Not a whole number of cents');
  });

  it('rejects negative amounts', () => {
    expect(() => cents(-1)).toThrow('Cents cannot be negative: -1');
  });
});

describe('arithmetic', () => {
  it('adds exactly, where floats would not', () => {
    expect(0.1 + 0.2).not.toBe(0.3); // the problem integer cents avoid
    expect(addCents(cents(10), cents(20))).toBe(30);
  });

  it('subtracts down to zero', () => {
    expect(subCents(cents(340), cents(120))).toBe(220);
    expect(subCents(cents(340), cents(340))).toBe(0);
  });

  it('throws when the result would be negative', () => {
    expect(() => subCents(cents(100), cents(101))).toThrow('Cents cannot be negative: -1');
  });

  it('throws when the sum is too large to be exact', () => {
    expect(() => addCents(cents(Number.MAX_SAFE_INTEGER), cents(1))).toThrow(
      'Not a whole number of cents',
    );
  });

  it('compares and sorts', () => {
    expect(compareCents(cents(1), cents(2))).toBe(-1);
    expect(compareCents(cents(2), cents(2))).toBe(0);
    expect(compareCents(cents(3), cents(2))).toBe(1);
    expect([cents(300), cents(5), cents(40)].sort(compareCents)).toEqual([5, 40, 300]);
  });

  it('knows zero', () => {
    expect(isZero(cents(0))).toBe(true);
    expect(isZero(cents(1))).toBe(false);
  });
});

describe('formatCents', () => {
  // \u00A0 is the non-breaking space Intl puts between the amount and € in German.
  it.each<[number, string, string]>([
    [340, '3,40\u00A0€', '€3.40'],
    [0, '0,00\u00A0€', '€0.00'],
    [5, '0,05\u00A0€', '€0.05'],
    [123450, '1.234,50\u00A0€', '€1,234.50'],
    [100000000, '1.000.000,00\u00A0€', '€1,000,000.00'],
  ])('formats %i cents as "%s" (de) and "%s" (en)', (amount, de, en) => {
    expect(formatCents(cents(amount), 'de')).toBe(de);
    expect(formatCents(cents(amount), 'en')).toBe(en);
  });

  it('uses a non-breaking space, not a normal one', () => {
    expect(formatCents(cents(340), 'de')).not.toBe('3,40 €');
  });
});

describe('parseMoneyInput', () => {
  it.each<[string, number]>([
    ['3,40', 340],
    ['3.40', 340],
    ['3', 300],
    ['3,4', 340],
    ['3.4', 340],
    ['0,05', 5],
    [' 3,40 ', 340],
    ['3 ,40', 340],
    ['\u00A03,40', 340],
    ['12', 1200],
    ['007,50', 750],
  ])('reads "%s" as %i cents', (text, expected) => {
    expect(parseMoneyInput(text)).toBe(expected);
  });

  it.each([
    '', // empty
    '   ', // only spaces
    'abc',
    '3,405', // three decimals: typo or thousands dot, never guess
    '1.234', // German thousands dot: refused for the same reason
    '1.234,50', // thousands separators are not supported
    '-3', // negative
    '+3',
    '0',
    '0,00',
    '3,', // separator without cents
    ',50', // cents without euros
    '3,4,0',
    '3 €',
    '1e3',
    '99999999999999999', // too large to be exact
  ])('refuses "%s"', (text) => {
    expect(parseMoneyInput(text)).toBeNull();
  });

  it('returns a value usable as Cents', () => {
    const parsed: Cents | null = parseMoneyInput('2,50');
    expect(parsed === null ? null : formatCents(parsed, 'de')).toBe('2,50\u00A0€');
  });
});
