// Money is counted in whole euro cents (integers) everywhere inside the apps.
// Why: computers store decimals like 0.1 in binary, where they are not exact, so
// `0.1 + 0.2` is 0.30000000000000004 and `3 * 1.15` is 3.4499999999999997.
// Integer cents are exact: 3 × 115 = 345, every time. The API sends integer cents too.
// An amount becomes "3,40 €" only at the very last step, on screen (formatCents).

/**
 * Whole euro cents, never negative.
 * At runtime it is a plain number. The "brand" exists only for TypeScript: a raw number
 * like 3.4 cannot be passed where Cents is expected without going through cents(), which checks it.
 */
export type Cents = number & { readonly __brand: 'Cents' };

/** The two app languages. Each maps to one fixed money format. */
export type MoneyLocale = 'de' | 'en';

/**
 * Turns a number into Cents, or throws.
 * Rejects fractions (3.4), NaN, Infinity, numbers too large to be exact, and negatives:
 * this API never sends a negative amount (a refund is a positive amount on its own).
 */
export function cents(value: number): Cents {
  if (!Number.isSafeInteger(value)) {
    throw new Error(`Not a whole number of cents: ${value}`);
  }
  if (value < 0) {
    throw new Error(`Cents cannot be negative: ${value}`);
  }
  return value as Cents;
}

/** a + b. Goes through cents() so the result is checked too. */
export function addCents(a: Cents, b: Cents): Cents {
  return cents(a + b);
}

/** a − b. Throws if b is larger than a, because money can never go below zero here. */
export function subCents(a: Cents, b: Cents): Cents {
  return cents(a - b);
}

/** −1 if a < b, 0 if equal, 1 if a > b. Works directly as an Array.sort comparator. */
export function compareCents(a: Cents, b: Cents): -1 | 0 | 1 {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/** True for exactly 0 cents. */
export function isZero(amount: Cents): boolean {
  return amount === 0;
}

// The BCP 47 language tag used for each app language. de-DE puts € after the amount
// ("3,40 €"); en-GB puts it first ("€3.40").
const LOCALE_TAGS: Record<MoneyLocale, string> = { de: 'de-DE', en: 'en-GB' };

// One formatter per language, created the first time it is needed and then reused.
// Creating an Intl.NumberFormat is slow (it loads locale data); reusing one was about
// 86× faster when formatting 2,000 amounts on a laptop (learning guide 09); on a cheap phone
// the gap is larger, and a history list re-formats every amount on each render.
const formatters = new Map<MoneyLocale, Intl.NumberFormat>();

function formatterFor(locale: MoneyLocale): Intl.NumberFormat {
  let formatter = formatters.get(locale);
  if (formatter === undefined) {
    formatter = new Intl.NumberFormat(LOCALE_TAGS[locale], { style: 'currency', currency: 'EUR' });
    formatters.set(locale, formatter);
  }
  return formatter;
}

/**
 * Formats cents as euros for display: 340 → "3,40 €" (de) or "€3.40" (en).
 * The German space before € is a non-breaking space (U+00A0), so the amount and the €
 * never end up on different lines. Dividing by 100 is safe here: it is for display only.
 */
export function formatCents(amount: Cents, locale: MoneyLocale): string {
  return formatterFor(locale).format(amount / 100);
}

// Whole euros, then optionally one separator (comma or dot) and one or two cent digits.
const MONEY_INPUT = /^(\d+)(?:[.,](\d{1,2}))?$/;

/**
 * Reads an amount typed by the cashier (the till's partial-refund field) as Cents.
 * Returns null when the text is not a clear, positive amount.
 *
 * Rules:
 * - Spaces anywhere are ignored (also the non-breaking space).
 * - Comma or dot is the decimal sign, so "3,40" and "3.40" both work, whatever the app language.
 * - At most two digits after it: "3,4" is 3,40 €; "3,405" is refused, because a third
 *   decimal is either a typo or a German thousands dot ("1.234"), and guessing could refund
 *   a thousand times too much. Thousands separators are therefore not supported.
 * - No signs, letters or €: "-3", "+3", "abc", "3 €" are refused.
 * - 0 is refused: a refund of nothing is not a valid input.
 * - The digits are turned into cents with integer maths on the two parts, never with
 *   parseFloat (parseFloat("3,40") is 3: the cents vanish silently).
 */
export function parseMoneyInput(text: string): Cents | null {
  const compact = text.replace(/\s/g, '');
  const match = MONEY_INPUT.exec(compact);
  if (match === null) return null;

  const euros = Number(match[1]);
  const centDigits = (match[2] ?? '').padEnd(2, '0'); // "4" → "40", "" → "00"
  const value = euros * 100 + Number(centDigits);

  if (!Number.isSafeInteger(value) || value === 0) return null;
  return value as Cents;
}
