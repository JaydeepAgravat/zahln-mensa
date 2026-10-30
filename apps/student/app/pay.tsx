// "/pay?order=<id>": where the scanner, the typed code and the deep link zahln://pay?order=<id>
// all land. Only reachable when signed in (the guard in app/_layout.tsx).
// For now it only shows the order id; F5 loads the order here and F6 turns this one route into
// the reducer-driven pay flow.
import { useTranslation } from '@mensa/i18n';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button } from '@/components/Button';
import { parseOrderCode } from '@/scan/orderCode';
import { useTheme } from '@/theme';

export default function Pay() {
  const { t } = useTranslation();
  const { colors, spacing, type } = useTheme();
  const router = useRouter();
  // The `order` query parameter. A deep link can carry anything, so it is checked with the same
  // rule as a scanned code before it is shown or (in F5) sent to the server.
  const { order } = useLocalSearchParams<{ order?: string }>();
  const orderId = parseOrderCode(order ?? '');

  return (
    <SafeAreaView
      edges={['bottom']}
      style={[styles.screen, { padding: spacing.lg, gap: spacing.xl }]}
    >
      <Stack.Screen options={{ title: t('pay.title') }} />
      {orderId !== null ? (
        <View style={{ gap: spacing.sm }}>
          <Text accessibilityRole="header" style={[type.titleLarge, { color: colors.onSurface }]}>
            {t('pay.order', { orderId })}
          </Text>
          <Text style={[type.bodyLarge, { color: colors.onSurfaceVariant }]}>
            {t('pay.comingNext')}
          </Text>
        </View>
      ) : (
        <Text accessibilityRole="header" style={[type.titleLarge, { color: colors.error }]}>
          {t('pay.invalid')}
        </Text>
      )}
      {/* replace: Back from the scanner should not come back to this screen. */}
      <Button
        variant={orderId !== null ? 'outlined' : 'filled'}
        label={t('pay.scanAgain')}
        onPress={() => router.replace('/scan')}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
});
