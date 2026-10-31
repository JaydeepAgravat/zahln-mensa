import {
  attentionReason,
  checkingPhase,
  orderStatus,
  paymentStatus,
  refundStatus,
  type StatusStyle,
} from '@mensa/tokens';
import { describe, expect, it } from 'vitest';
import de from './de.json';
import en from './en.json';
import { createI18n, languages, moneyLocaleFor, pickLanguage } from './index';

/** Every leaf of a nested translation object as 'a.b.c' → text. */
function flatten(node: object, prefix = ''): Map<string, unknown> {
  const out = new Map<string, unknown>();
  for (const [key, value] of Object.entries(node)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'object' && value !== null) {
      for (const [p, v] of flatten(value as object, path)) out.set(p, v);
    } else {
      out.set(path, value);
    }
  }
  return out;
}

const deKeys = flatten(de);
const enKeys = flatten(en);

describe('pickLanguage', () => {
  it.each([
    [['de-DE'], 'de'],
    [['de-AT'], 'de'],
    [['en-GB'], 'en'],
    [['en-US', 'de-DE'], 'en'],
    [['fr-FR', 'de'], 'de'],
    [['DE_de'], 'de'],
    [['fr'], 'en'],
    [['tr-TR', 'fr-FR'], 'en'],
    [[], 'en'],
    [[''], 'en'],
  ] as const)('%j → %s', (preferred, expected) => {
    expect(pickLanguage(preferred)).toBe(expected);
  });
});

describe('moneyLocaleFor', () => {
  it('maps each language to its money format', () => {
    expect(moneyLocaleFor('de')).toBe('de');
    expect(moneyLocaleFor('en')).toBe('en');
  });
});

describe('resources', () => {
  it('lists German first', () => {
    expect(languages).toEqual(['de', 'en']);
  });

  it('de.json and en.json have exactly the same keys', () => {
    expect([...deKeys.keys()].sort()).toEqual([...enKeys.keys()].sort());
  });

  it.each([
    ['de', deKeys],
    ['en', enKeys],
  ] as const)('%s: every value is a non-empty string', (_, keys) => {
    for (const [key, value] of keys) {
      expect(typeof value, key).toBe('string');
      expect((value as string).trim(), key).not.toBe('');
    }
  });

  it('has a text for every status label key in @mensa/tokens', () => {
    const maps: Record<string, StatusStyle>[] = [
      orderStatus,
      paymentStatus,
      refundStatus,
      checkingPhase,
      attentionReason,
    ];
    const labelKeys = maps.flatMap((map) => Object.values(map).map((style) => style.labelKey));
    expect(labelKeys).toHaveLength(16);
    for (const key of labelKeys) {
      expect(deKeys.has(key), key).toBe(true);
    }
    for (const key of labelKeys) {
      expect(enKeys.has(key), key).toBe(true);
    }
  });
});

describe('createI18n', () => {
  it('follows the device language', () => {
    const i18n = createI18n({ preferredLanguages: ['de-DE'] });
    expect(i18n.language).toBe('de');
    expect(i18n.t('status.order.paid')).toBe('Bezahlt');
  });

  it('falls back to English for other device languages', () => {
    const i18n = createI18n({ preferredLanguages: ['fr-FR'] });
    expect(i18n.language).toBe('en');
    expect(i18n.t('home.tagline')).toBe('Pay for your meal with a QR code.');
  });

  it('lets a chosen language win over the device language', () => {
    const i18n = createI18n({ preferredLanguages: ['de-DE'], initialLanguage: 'en' });
    expect(i18n.language).toBe('en');
  });

  it('is ready immediately and switches language', async () => {
    const i18n = createI18n({ preferredLanguages: ['de-DE'] });
    expect(i18n.isInitialized).toBe(true);
    expect(i18n.t('app.name')).toBe('Mensa');
    expect(i18n.t('common.back')).toBe('Zurück');
    await i18n.changeLanguage('en');
    expect(i18n.language).toBe('en');
    expect(i18n.t('common.back')).toBe('Back');
  });

  it('keeps instances independent', async () => {
    const a = createI18n({ preferredLanguages: ['de'] });
    const b = createI18n({ preferredLanguages: ['de'] });
    await b.changeLanguage('en');
    expect(a.t('common.cancel')).toBe('Abbrechen');
    expect(b.t('common.cancel')).toBe('Cancel');
  });

  it('fills {{placeholders}} in both languages', async () => {
    const i18n = createI18n({ preferredLanguages: ['en'] });
    expect(i18n.t('session.signedInAs', { username: 'student' })).toBe('Signed in as student');
    await i18n.changeLanguage('de');
    expect(i18n.t('session.signedInAs', { username: 'student' })).toBe('Angemeldet als student');
  });

  it('has both plural forms (_one, _other) for every counted text, in both languages', () => {
    const counted = [...enKeys.keys()].filter((key) => /_(one|other)$/.test(key));
    expect(counted.length).toBeGreaterThan(0);
    for (const key of counted) {
      const base = key.replace(/_(one|other)$/, '');
      for (const keys of [enKeys, deKeys]) {
        expect(keys.has(`${base}_one`), base).toBe(true);
        expect(keys.has(`${base}_other`), base).toBe(true);
      }
    }
  });

  it('picks the plural form by count', async () => {
    const i18n = createI18n({ preferredLanguages: ['en'] });
    expect(i18n.t('history.checking', { count: 1 })).toBe('1 payment still being checked');
    expect(i18n.t('history.checking', { count: 2 })).toBe('2 payments still being checked');
    await i18n.changeLanguage('de');
    expect(i18n.t('history.checking', { count: 1 })).toBe('1 Zahlung wird noch geprüft');
    expect(i18n.t('history.checking', { count: 3 })).toBe('3 Zahlungen werden noch geprüft');
  });

  it('uses the same placeholders in German and English', () => {
    const placeholders = (text: unknown) =>
      String(text)
        .match(/\{\{\w+\}\}/g)
        ?.sort() ?? [];
    for (const [key, english] of enKeys) {
      expect(placeholders(deKeys.get(key)), key).toEqual(placeholders(english));
    }
  });

  it('rejects unknown keys at compile time', () => {
    const i18n = createI18n({ preferredLanguages: ['en'] });
    // @ts-expect-error: a typo in a key does not compile (typed keys via CustomTypeOptions).
    const typo = i18n.t('status.order.opne');
    // At runtime i18next returns the key itself, which is why the compile-time check matters.
    expect(typo).toBe('status.order.opne');
  });
});
