// What a screen reader says for the places where the visible text alone reads badly: a History
// row (four texts and a chip, spoken as one sentence), the price block, an order line ("2 ×"
// would be read as "2 multiplication sign"), the countdown. Pure (no React Native), so Vitest
// checks the exact sentences in both languages.
//
// The money and date strings come from the same formatters the screen shows (Intl). We pass
// "€8.20" / "8,20 €" as they are: the phone's speech engine already reads a currency amount as
// money ("8 euros 20"), in the voice's language, and words of our own could only get it wrong.
import { formatCents } from '@mensa/domain';
import { moneyLocaleFor, type Language, type useTranslation } from '@mensa/i18n';
import { paymentStatus } from '@mensa/tokens';
import { formatDateTime } from '../format/dateTime';
import type { HistoryRow } from '../history/pages';
import { LAST_MINUTE_SECONDS } from '../pay/countdown';

/** The app's typed t(): the screens pass the one from useTranslation(), tests a real instance's. */
export type Translate = ReturnType<typeof useTranslation>['t'];

/** "Confirmed, €8.20, Mensa am Campus, 30 Oct 2026, 09:36": status word first, then the rest. */
export function rowAccessibilityLabel(row: HistoryRow, t: Translate, language: Language): string {
  return t('history.row', {
    status: t(paymentStatus[row.status].labelKey),
    amount: formatCents(row.amountCents, moneyLocaleFor(language)),
    mensa: row.mensa.name,
    date: formatDateTime(row.createdAt, language),
  });
}

/**
 * "Your price, Student, €8.20". `groupName` is the translated price group, or '' when the order
 * has none (then "Your price, €8.20", not "Your price, , €8.20").
 */
export function priceAccessibilityLabel(amount: string, groupName: string, t: Translate): string {
  return groupName === ''
    ? t('pay.priceA11yNoGroup', { amount })
    : t('pay.priceA11y', { group: groupName, amount });
}

/** "2 times Vegetarian dish of the day" for the "2 × …" line (plural: "1 Soup", not "1 times"). */
export function itemAccessibilityLabel(quantity: number, name: string, t: Translate): string {
  return t('pay.itemA11y', { count: quantity, name });
}

/**
 * The countdown chip for screen readers, in whole minutes: "Time left to pay: about 5 minutes",
 * then "less than a minute" for the last 60 s. Not "4:57": TalkBack re-reads the element it is
 * on whenever its label changes, so a label with seconds made it talk every second (tried on
 * the emulator). In minutes it changes at most once a minute; the phase line under the price
 * still announces the last minute and "too late" by itself.
 */
export function countdownAccessibilityLabel(seconds: number, t: Translate): string {
  if (seconds > LAST_MINUTE_SECONDS) {
    return t('pay.timeLeftA11y', { count: Math.ceil(seconds / 60) });
  }
  return t('pay.timeLeftLastMinuteA11y');
}
