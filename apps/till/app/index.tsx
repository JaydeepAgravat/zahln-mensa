// Home ("/"), a placeholder until the cashier login (S2) and the order screen (S3) arrive. It
// already shows the till's name, what the screen will do, and the language switch.
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useTranslation } from '@mensa/i18n';
import { LanguageSwitch, useTheme } from '@mensa/ui';
import { saveLanguage } from '@mensa/ui/storage';
import { StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { keyValueStorage } from '@/storage/appStorage';

export default function Home() {
  const { t } = useTranslation();
  const { colors, spacing, type } = useTheme();
  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.surface, gap: spacing.lg }]}>
      {/* Decorative: the heading says the same thing, so screen readers skip the icon. */}
      <MaterialIcons
        name="point-of-sale"
        size={80}
        color={colors.primary}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      />
      <Text accessibilityRole="header" style={[type.headlineSmall, { color: colors.onSurface }]}>
        {t('till.name')}
      </Text>
      <Text style={[type.bodyLarge, { color: colors.onSurfaceVariant }]}>{t('till.tagline')}</Text>
      {/* Saved in the till's MMKV, so the next start (or page load, on the web) uses it too. */}
      <LanguageSwitch onChange={(language) => saveLanguage(keyValueStorage(), language)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
