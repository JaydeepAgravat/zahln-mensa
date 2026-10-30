// Placeholder home screen ("/"). Proves the theme, the icon font and routing work; the real
// screens (login, scan, pay, history) replace it from F3 on. English only until i18n (F2).
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '@/theme';

export default function Home() {
  const { colors, spacing, type } = useTheme();
  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.surface, gap: spacing.lg }]}>
      {/* Decorative: the heading says the same thing, so screen readers skip the icon. */}
      <MaterialIcons
        name="restaurant"
        size={64}
        color={colors.primary}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      />
      <Text accessibilityRole="header" style={[type.headlineSmall, { color: colors.onSurface }]}>
        Mensa
      </Text>
      <Text style={[type.bodyLarge, { color: colors.onSurfaceVariant }]}>
        Pay for your meal with a QR code.
      </Text>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
