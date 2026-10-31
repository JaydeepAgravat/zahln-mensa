// The left side of the order screen once the order is paid: a large green "Paid", the amount,
// the payer's price group and name, and "Next order". receipt.ts decides what is known.
import { formatCents } from '@mensa/domain';
import { moneyLocaleFor, pickLanguage, useTranslation } from '@mensa/i18n';
import { paymentStatus } from '@mensa/tokens';
import { Button, StatusChip, useAnnounceOnIos, useTheme } from '@mensa/ui';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { StyleSheet, Text, View } from 'react-native';
import type { Receipt } from './receipt';

interface PaidPanelProps {
  receipt: Receipt;
  /** "Next order": forget this order and back to the empty menu. */
  onNext: () => void;
}

export function PaidPanel({ receipt, onNext }: PaidPanelProps) {
  const { t, i18n } = useTranslation();
  const { colors, spacing, type } = useTheme();
  const locale = moneyLocaleFor(pickLanguage([i18n.language]));
  const title = t('till.order.paid');
  // Said once, when the order becomes paid: the word alone, so the payment read arriving a
  // moment later (with the amount) does not make VoiceOver speak a second time. iOS only;
  // on Android the title below is a polite live region, which TalkBack reads by itself.
  useAnnounceOnIos(title);

  const { amountCents, priceGroup, payerName } = receipt;
  const amount = amountCents === null ? null : formatCents(amountCents, locale);
  const group = priceGroup === null ? null : t(`priceGroup.${priceGroup}`);

  return (
    <View style={[styles.panel, { gap: spacing.lg }]}>
      {/* Decorative: the title says the same in words. */}
      <MaterialIcons
        name="check-circle"
        size={72}
        color={colors.success}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      />
      {/* The title alone is the live region (see above), so it is read once. */}
      <Text
        accessibilityRole="header"
        accessibilityLiveRegion="polite"
        style={[type.displaySmall, styles.centered, { color: colors.success }]}
      >
        {title}
      </Text>
      {amount !== null && group !== null ? (
        // One element for screen readers: "Paid, €4.80, Staff, by Test Staff".
        <View
          accessible
          accessibilityLabel={t('till.order.receiptA11y', {
            amount,
            group,
            name: payerName ?? '',
          })}
          style={[styles.panel, { gap: spacing.xs }]}
        >
          <Text style={[type.displaySmall, styles.amount, { color: colors.onSurface }]}>
            {amount}
          </Text>
          <Text style={[type.titleLarge, styles.centered, { color: colors.onSurface }]}>
            {group}
          </Text>
          {payerName !== null && (
            // Smaller: the cashier sees who paid, as at any till; the customer is right there.
            <Text style={[type.bodyLarge, styles.centered, { color: colors.onSurfaceVariant }]}>
              {t('till.order.paidBy', { name: payerName })}
            </Text>
          )}
        </View>
      ) : (
        // The order is paid (the till's truth); only the details are still on their way.
        <Text style={[type.bodyLarge, styles.centered, { color: colors.onSurfaceVariant }]}>
          {t('till.order.receiptLoading')}
        </Text>
      )}
      {/* The payment's own word, only once it says confirmed: a stale "pending" read next to
          "Paid" would only confuse. Icon + word + colour, like every status. */}
      {receipt.confirmed && (
        // Wrapped to centre it: a Chip hugs its text at the start of its parent.
        <View style={styles.chip}>
          <StatusChip status={paymentStatus.confirmed} />
        </View>
      )}
      <View style={styles.next}>
        <Button large label={t('till.order.nextOrder')} onPress={onNext} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { alignItems: 'center', alignSelf: 'stretch' },
  centered: { textAlign: 'center' },
  chip: { alignSelf: 'stretch', flexDirection: 'row', justifyContent: 'center' },
  amount: { textAlign: 'center', fontVariant: ['tabular-nums'] },
  // Full width of the left pane, capped so it does not stretch across a wide window.
  next: { alignSelf: 'stretch', maxWidth: 480, width: '100%', marginHorizontal: 'auto' },
});
