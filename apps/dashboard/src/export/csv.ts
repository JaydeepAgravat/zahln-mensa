// The payment search as a CSV file for finance: pure text building, tested in Node (csv.test.ts).
//
// Who opens it: the finance team, in Excel, by double-click. Everything here serves that:
// - Two dialects by app language. A German Excel splits a line on ";" (Windows takes the list
//   separator from the region, and a region whose decimal sign is the comma cannot also use
//   the comma between fields) and reads "3,40" as a number; an English Excel splits on "," and
//   reads "3.40". The language switch picks the one the user's Excel most likely expects.
// - A UTF-8 byte order mark first: without it Excel guesses the old Windows code page and shows
//   "GÃ¤ste" for "Gäste".
// - RFC 4180: CRLF between records, every field in double quotes, a quote inside doubled. A
//   name with a comma, a semicolon or a line break then stays one field in either dialect.
// - Amounts as plain numbers ("3,40"), the currency in its own column: "3,40 €" would be text
//   to Excel, and a SUM over it would be 0.
// - Times as "2026-10-28 12:01:47", Berlin time: Excel reads it as a date and time in every
//   region, it sorts as text too, and nobody has to guess whether 03/04 is March or April.
// - Formula injection (OWASP "CSV injection"): a field starting with = + - @ tab or CR would be
//   run as a formula by Excel; a leading single quote makes it plain text (see escapeFormula).
import type { AttentionReason, Payment } from '@mensa/api';
import { berlinDate, berlinWallClock, cents, isValidDate } from '@mensa/domain';
import type { Language, useTranslation } from '@mensa/i18n';
import { attentionReason, paymentStatus } from '@mensa/tokens';
import type { SearchFilters } from '../payments/filters';

export type Translate = ReturnType<typeof useTranslation>['t'];

/** How one CSV file separates fields and writes decimals. */
export interface CsvDialect {
  separator: ';' | ',';
  decimal: ',' | '.';
}

/** German Excel: ";" and "3,40". English Excel: "," and "3.40". */
export const CSV_DIALECTS = {
  de: { separator: ';', decimal: ',' },
  en: { separator: ',', decimal: '.' },
} as const satisfies Record<Language, CsvDialect>;

/** U+FEFF, written as the bytes EF BB BF in UTF-8: tells Excel the file is UTF-8. */
export const BOM = '﻿';

/** RFC 4180's line break, also what Excel writes. */
export const CRLF = '\r\n';

/** The first characters that make Excel (and LibreOffice, Google Sheets) start a formula. */
const FORMULA_START = /^[=+\-@\t\r]/;

/**
 * "=SUM(A1)" → "'=SUM(A1)". Excel takes a leading single quote as "this cell is text" and does
 * not show it in the cell, so the value reads as it was and can never run. Only for text that
 * starts like a formula: an id or a name is left exactly as it is.
 */
export function escapeFormula(text: string): string {
  return FORMULA_START.test(text) ? `'${text}` : text;
}

/** One field: formula-escaped, then in double quotes with every quote inside doubled. */
export function csvField(text: string): string {
  return `"${escapeFormula(text).replaceAll('"', '""')}"`;
}

/**
 * The whole file: BOM, the header line, one line per row, each line ending in CRLF (also the
 * last: RFC 4180 allows it, and a file that ends in a line break appends cleanly).
 */
export function csvDocument(
  header: readonly string[],
  rows: readonly (readonly string[])[],
  dialect: CsvDialect,
): string {
  const line = (fields: readonly string[]) => fields.map(csvField).join(dialect.separator) + CRLF;
  return BOM + line(header) + rows.map(line).join('');
}

/**
 * 340 → "3,40" (or "3.40"): euros and two cent digits, no currency sign, no thousands
 * separator (Excel reads "1.234,50" fine in German but "1,234.50" in a German Excel would be
 * text; without one both read the same). Integer arithmetic on the cents: no float rounding.
 * cents() refuses a broken amount (3.4, -1): a wrong number in a finance file is worse than an
 * export that stops.
 */
export function amountText(amountCents: number, decimal: CsvDialect['decimal']): string {
  const value = cents(amountCents);
  const euros = Math.floor(value / 100);
  const rest = String(value % 100).padStart(2, '0');
  return `${euros}${decimal}${rest}`;
}

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * "2026-10-28T11:01:47.123Z" → "2026-10-28 12:01:47", the Berlin wall clock (winter time,
 * +01:00). Seconds kept, milliseconds dropped: finance compares times with logs to the second,
 * and Excel shows no milliseconds anyway. A text that is not a time stays as it came.
 */
export function berlinTimestamp(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  const wall = berlinWallClock(ms);
  const date = `${wall.getUTCFullYear()}-${pad(wall.getUTCMonth() + 1)}-${pad(wall.getUTCDate())}`;
  const time = `${pad(wall.getUTCHours())}:${pad(wall.getUTCMinutes())}:${pad(wall.getUTCSeconds())}`;
  return `${date} ${time}`;
}

/** The columns, in file order. The header words are translated (dashboard.export.column.*). */
export const CSV_COLUMNS = [
  'paymentId',
  'createdAt',
  'updatedAt',
  'status',
  'mensa',
  'till',
  'payerId',
  'payerName',
  'priceGroup',
  'amount',
  'refunded',
  'pendingRefund',
  'refundable',
  'currency',
  'needsAttention',
  'attentionReasons',
  'orderId',
  'version',
] as const;

export type CsvColumn = (typeof CSV_COLUMNS)[number];

/** The header line's words in the app language. */
export function csvHeader(t: Translate): string[] {
  return CSV_COLUMNS.map((column) => t(`dashboard.export.column.${column}`));
}

/** The reasons in words, "|" between them: one cell, and "|" appears in no reason's text. */
function reasonsText(reasons: readonly AttentionReason[], t: Translate): string {
  return reasons.map((reason) => t(attentionReason[reason].labelKey)).join(' | ');
}

/** One payment as one line of fields, in CSV_COLUMNS order. Words in the app language. */
export function paymentRow(payment: Payment, language: Language, t: Translate): string[] {
  const { decimal } = CSV_DIALECTS[language];
  const byColumn: Record<CsvColumn, string> = {
    paymentId: payment.id,
    createdAt: berlinTimestamp(payment.createdAt),
    updatedAt: berlinTimestamp(payment.updatedAt),
    status: t(paymentStatus[payment.status].labelKey),
    mensa: payment.mensa.name,
    till: payment.till.name,
    payerId: payment.payer.id,
    payerName: payment.payer.displayName,
    priceGroup: t(`priceGroup.${payment.priceGroup}`),
    amount: amountText(payment.amountCents, decimal),
    refunded: amountText(payment.refundedAmountCents, decimal),
    pendingRefund: amountText(payment.pendingRefundAmountCents, decimal),
    refundable: amountText(payment.refundableAmountCents, decimal),
    currency: payment.currency,
    needsAttention: t(payment.needsAttention ? 'dashboard.export.yes' : 'dashboard.export.no'),
    attentionReasons: reasonsText(payment.attentionReasons, t),
    orderId: payment.orderId,
    version: String(payment.version),
  };
  return CSV_COLUMNS.map((column) => byColumn[column]);
}

/** Keeps only what is safe in a file name on every OS: lower-case letters, digits, _ and -. */
export function safeFileNamePart(text: string): string {
  return text.toLowerCase().replaceAll(/[^a-z0-9_-]/g, '-');
}

/**
 * The file name of an export:
 * - from and to: "mensa-payments_2026-10-28_2026-10-28.csv" (the days of the search);
 * - only from: up to today, "mensa-payments_2026-10-28_2026-10-31.csv";
 * - only to: "mensa-payments_until_2026-10-28.csv";
 * - no dates: the day of the export, "mensa-payments_2026-10-31.csv".
 * Today is the Berlin day at `nowMs` (server time). The text search is NOT in the name: ids are
 * 20 characters, and a name is not where finance looks up what was searched. Dates that are
 * not real dates are ignored, and the result passes safeFileNamePart anyway: the filters come
 * from a URL anyone can type, and "../" must never reach a download name.
 */
export function exportFilename(filters: Pick<SearchFilters, 'from' | 'to'>, nowMs: number): string {
  const from = isValidDate(filters.from) ? filters.from : '';
  const to = isValidDate(filters.to) ? filters.to : '';
  const today = berlinDate(nowMs);
  const parts = from !== '' ? [from, to !== '' ? to : today] : to !== '' ? ['until', to] : [today];
  return `mensa-payments_${parts.map(safeFileNamePart).join('_')}.csv`;
}
