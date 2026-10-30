// One payment in the History list: status chip and amount on the first line, mensa and date on
// the second. Every row has the SAME height (rowHeight), which lets the list compute where any
// row is without measuring it (getItemLayout in app/history/index.tsx).
import { formatCents } from '@mensa/domain';
import { moneyLocaleFor, useTranslation, type Language } from '@mensa/i18n';
import { paymentStatus } from '@mensa/tokens';
import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { rowAccessibilityLabel } from '@/a11y/labels';
import { StatusChip } from '@/components/StatusChip';
import { formatDateTime } from '@/format/dateTime';
import { useTheme } from '@/theme';
import type { HistoryRow } from './pages';

/**
 * The row height at normal text size, in dp: 12 + 12 padding, the 32 dp chip, 4 gap, a 20 dp
 * line of text, and room to spare. At least 72 dp (an M3 two-line list item).
 */
const ROW_HEIGHT_DP = 80;

/**
 * The row height for the phone's text size. `fontScale` is the user's "font size" setting
 * (1 = normal, 1.3 = large). Text grows with it, so the row must too, or large text would be
 * cut off. Scaling the whole row (padding and chip included, which do not grow) leaves a little
 * extra room at large sizes: wasted space is fine, clipped text is not.
 */
export function rowHeight(fontScale: number): number {
  return Math.round(ROW_HEIGHT_DP * fontScale);
}

interface PaymentRowProps {
  row: HistoryRow;
  language: Language;
  height: number;
  /** Opens the payment's detail. Must be the same function every render, or memo is useless. */
  onPress: (paymentId: string) => void;
}

/**
 * memo: FlatList re-renders its visible rows whenever the list re-renders (a poll, the footer
 * spinner). A memoised row renders again only when its props change, i.e. when this payment's
 * data changed. That works because the data keeps unchanged rows as the same objects
 * (replaceEqualDeep in useHistory).
 */
export const PaymentRow = memo(function PaymentRow({
  row,
  language,
  height,
  onPress,
}: PaymentRowProps) {
  const { t } = useTranslation();
  const { colors, spacing, type } = useTheme();
  const status = paymentStatus[row.status];
  const amount = formatCents(row.amountCents, moneyLocaleFor(language));
  const date = formatDateTime(row.createdAt, language);

  return (
    <Pressable
      // One element for screen readers: "Confirmed, €8.20, Mensa am Campus, 30 Oct 2026, 09:36,
      // button, Opens the payment" instead of four separate stops per payment.
      accessible
      accessibilityRole="button"
      accessibilityLabel={rowAccessibilityLabel(row, t, language)}
      accessibilityHint={t('history.rowHint')}
      onPress={() => onPress(row.id)}
      style={({ pressed }) => [
        styles.row,
        pressed && { backgroundColor: colors.surfaceVariant },
        {
          // A fixed height, not minHeight: getItemLayout promises the list this exact number.
          height,
          paddingHorizontal: spacing.lg,
          gap: spacing.xs,
          borderBottomColor: colors.outlineVariant,
        },
      ]}
    >
      <View style={styles.line}>
        {/* The chip is its own screen-reader element elsewhere; here the row's label already
            says the status, so Android must not stop on the chip a second time. */}
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <StatusChip status={status} />
        </View>
        <Text numberOfLines={1} style={[type.titleMedium, { color: colors.onSurface }]}>
          {amount}
        </Text>
      </View>
      {/* One line, cut with "…" so the row keeps its height. The date comes first: with large
          text the end of the line is cut, and losing part of the mensa name (it is on the
          detail screen too) is better than losing the time. */}
      <Text numberOfLines={1} style={[type.bodyMedium, { color: colors.onSurfaceVariant }]}>
        {`${date} · ${row.mensa.name}`}
      </Text>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  row: {
    justifyContent: 'center',
    // Inside the row's height, so the rows sit exactly `height` apart (no separator to add).
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
});
