// Placeholder home screen ("/"). Proves the theme, the icon font, routing and both languages
// work; the real screens (login, scan, pay, history) replace it from F3 on.
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useTranslation } from '@mensa/i18n';
import { StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LanguageSwitch } from '@/components/LanguageSwitch';
import { useTheme } from '@/theme';

export default function Home() {
  const { t } = useTranslation();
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
        {t('app.name')}
      </Text>
      <Text style={[type.bodyLarge, { color: colors.onSurfaceVariant }]}>{t('home.tagline')}</Text>
      <LanguageSwitch />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
