// What a screen reader says for the till's rows and blocks where the visible text alone reads
// badly: a menu row is a name and three prices in columns (read one by one they lose their
// column headers), a basket line is a name and a bare number, the totals are three amounts.
// Pure (no React Native), so Vitest checks the exact sentences in both languages.
//
// The amounts are formatted exactly as on screen (formatCents): the speech engine reads
// "1,10 €" / "€1.10" as money in the voice's language by itself.
import type { MenuItem } from '@mensa/api';
import { cents, formatCents } from '@mensa/domain';
import { moneyLocaleFor, type Language, type useTranslation } from '@mensa/i18n';
import { paymentStatus } from '@mensa/tokens';
import type { Totals } from '../menu/basket';
import { itemName } from '../menu/mensa';
import { formatBerlinDateTime, formatBerlinTime, isTodayBerlin } from '../refunds/berlinTime';
import type { RefundRow } from '../refunds/list';

/** The app's typed t(): the screens pass the one from useTranslation(), tests a real instance's. */
export type Translate = ReturnType<typeof useTranslation>['t'];

/** The three price groups, in the order of the menu's columns and the totals. */
export const PRICE_GROUPS = ['student', 'staff', 'guest'] as const;
export type PriceGroupKey = (typeof PRICE_GROUPS)[number];

/** "Studierende 1,10 €, Bedienstete 1,40 €, Gäste 1,70 €": each group named with its amount. */
function pricesSentence(
  amounts: Record<PriceGroupKey, number>,
  t: Translate,
  language: Language,
): string {
  const locale = moneyLocaleFor(language);
  return PRICE_GROUPS.map((group) =>
    t('till.menu.priceA11y', {
      group: t(`priceGroup.${group}`),
      amount: formatCents(cents(amounts[group]), locale),
    }),
  ).join(', ');
}

/** "Coffee, Student €1.10, Staff €1.40, Guest €1.70, add": one menu row as one sentence. */
export function menuRowLabel(item: MenuItem, t: Translate, language: Language): string {
  return t('till.menu.rowA11y', {
    name: itemName(item, language),
    prices: pricesSentence(item.prices, t, language),
  });
}

/** "Total: Student €4.70, Staff €7.00, Guest €9.00". */
export function totalsLabel(sums: Totals, t: Translate, language: Language): string {
  return t('till.totals.a11y', { prices: pricesSentence(sums, t, language) });
}

/**
 * What a screen reader says for the order's countdown: the nearest whole minute ("about 4
 * minutes left"; 61 to 89 s is "about 1 minute"), then "less than a minute" for the last 60 s. Not the visible "4:59": that would change on
 * every tick for a cashier who stays on the chip, and the chip is not a live region anyway, so
 * nobody is interrupted while the time runs.
 */
export function countdownLabel(seconds: number, t: Translate): string {
  if (seconds > 60) return t('till.order.timeLeftA11y', { count: Math.round(seconds / 60) });
  return t('till.order.timeLeftLastMinuteA11y');
}

/**
 * When a payment was made, as the refunds list shows it: "09:01" for today, the date as well
 * for an older one (a search result). Berlin time, like the list's "today".
 */
export function paymentTime(createdAt: string, language: Language, nowMs: number): string {
  return isTodayBerlin(createdAt, nowMs)
    ? formatBerlinTime(createdAt)
    : formatBerlinDateTime(createdAt, language);
}

/**
 * One row of the refunds list as one sentence, so TalkBack and VoiceOver read the row as one
 * button instead of five loose texts: "09:01, Guest, Test Guest, €6.00, €1.50 refunded, a
 * refund is pending". The status word comes first only when it is not "confirmed" (a search
 * can find a pending or declined payment; today's list holds confirmed ones only).
 */
export function refundRowLabel(
  row: RefundRow,
  t: Translate,
  language: Language,
  nowMs: number,
): string {
  const locale = moneyLocaleFor(language);
  const parts = [
    t('till.refunds.rowA11y', {
      time: paymentTime(row.createdAt, language, nowMs),
      group: t(`priceGroup.${row.priceGroup}`),
      name: row.payerName,
      amount: formatCents(row.amountCents, locale),
    }),
  ];
  if (row.status !== 'confirmed') parts.unshift(t(paymentStatus[row.status].labelKey));
  if (row.refundedAmountCents > 0) {
    parts.push(
      t('till.refunds.rowRefundedA11y', {
        amount: formatCents(row.refundedAmountCents, locale),
      }),
    );
  }
  if (row.pendingRefundAmountCents > 0) parts.push(t('till.refunds.rowPendingA11y'));
  return parts.join(', ');
}
