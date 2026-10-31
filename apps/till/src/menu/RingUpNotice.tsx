// Why "Ring up" did not give an order, with what the cashier can do: "Try again" (the same
// key, or a new one after a key mismatch; the reducer decides) and "Discard" (back to the
// basket). Shown in the basket panel above its buttons while the order intent is `failed`.
import { useTranslation } from '@mensa/i18n';
import { Button, useTheme } from '@mensa/ui';
import { StyleSheet, Text, View } from 'react-native';
import { canRetry, type OrderFailure } from '@/order/intent';

interface RingUpNoticeProps {
  reason: OrderFailure;
  onRetry: () => void;
  onDiscard: () => void;
}

export function RingUpNotice({ reason, onRetry, onDiscard }: RingUpNoticeProps) {
  const { t } = useTranslation();
  const { colors, spacing, type } = useTheme();

  function message(): string {
    switch (reason.kind) {
      case 'lost':
        return t('till.ringUp.error.lost');
      case 'notOnMenu':
        return t('till.ringUp.error.notOnMenu');
      case 'keyMismatch':
        return t('till.ringUp.error.keyMismatch');
      case 'problem':
        return t('till.ringUp.error.problem', { code: reason.code });
    }
  }

  return (
    // The alert role (iOS, web) and a live region (Android): read out when it appears, since
    // the focus is still on the Ring up button the cashier tapped.
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      style={[
        styles.notice,
        { backgroundColor: colors.errorContainer, padding: spacing.md, gap: spacing.md },
      ]}
    >
      <Text style={[type.bodyMedium, { color: colors.onErrorContainer }]}>{message()}</Text>
      <View style={[styles.actions, { gap: spacing.md }]}>
        <View style={styles.action}>
          <Button
            variant="outlined"
            label={t('till.ringUp.discard')}
            hint={t('till.ringUp.discardHint')}
            onPress={onDiscard}
          />
        </View>
        {canRetry(reason) && (
          <View style={styles.action}>
            <Button label={t('common.retry')} onPress={onRetry} />
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  notice: { borderRadius: 12 },
  actions: { flexDirection: 'row' },
  action: { flex: 1 },
});
