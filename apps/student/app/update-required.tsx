// "/update-required": this app version is older than the server's minAppVersion (GET /config),
// so it may not pay any more; the pay POST would answer 426 app_version_unsupported.
// Reached from the pay screen (F5: the config gate, or a 426 on the pay POST) and from home's
// Scan button when the config read at start already says this version is too old (U2).
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { configQuery } from '@mensa/api';
import { useTranslation } from '@mensa/i18n';
import { Button, useTheme } from '@mensa/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api } from '@/api';
import { config } from '@/config';

export default function UpdateRequired() {
  const { t } = useTranslation();
  const { colors, spacing, type } = useTheme();
  const router = useRouter();
  // Already in the cache (home or the pay screen just read it), so this costs no request.
  const { data } = useQuery({ ...configQuery(api), staleTime: 60_000 });

  return (
    <SafeAreaView style={[styles.screen, { padding: spacing.lg, gap: spacing.lg }]}>
      {/* Decorative: the heading says the same in words. */}
      <MaterialIcons
        name="system-update"
        size={64}
        color={colors.primary}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      />
      <Text accessibilityRole="header" style={[type.headlineSmall, { color: colors.onSurface }]}>
        {t('update.title')}
      </Text>
      <Text style={[type.bodyLarge, { color: colors.onSurfaceVariant, textAlign: 'center' }]}>
        {t('update.body')}
      </Text>
      <Text style={[type.bodyMedium, { color: colors.onSurfaceVariant, textAlign: 'center' }]}>
        {data === undefined
          ? t('update.current', { current: config.appVersion })
          : t('update.versions', { current: config.appVersion, required: data.minAppVersion })}
      </Text>
      {/* No store link yet: the app is not in a store. dismissTo pops back to the home screen
          already under us (replace would stack a second home); with none, it replaces. */}
      <View style={styles.actions}>
        <Button label={t('update.home')} onPress={() => router.dismissTo('/')} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  actions: { alignSelf: 'stretch' },
});
