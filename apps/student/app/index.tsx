// Home ("/"), only reachable when signed in (see the guard in app/_layout.tsx). It says who is
// signed in, starts a payment (Scan QR code) and opens the payments made so far (History).
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useTranslation } from '@mensa/i18n';
import { Button, LanguageSwitch, useTheme } from '@mensa/ui';
import { saveLanguage } from '@mensa/ui/storage';
import { useRouter } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { sessionStore } from '@/api';
import { useSession } from '@/session/useSession';
import { keyValueStorage } from '@/storage/appStorage';

export default function Home() {
  const { t } = useTranslation();
  const { colors, spacing, type } = useTheme();
  const session = useSession();
  const router = useRouter();
  // The guard only renders this screen while signed in; this check is for TypeScript, and
  // covers the one render in which sign out has happened and the guard has not yet acted.
  if (session.status !== 'signedIn') return null;
  const { user } = session.session;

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
      <View style={[styles.who, { gap: spacing.xs }]}>
        <Text style={[type.titleLarge, { color: colors.onSurface }]}>
          {t('session.signedInAs', { username: session.username })}
        </Text>
        <Text style={[type.bodyMedium, { color: colors.onSurfaceVariant }]}>
          {t('session.role', { role: t(`role.${user.role}`) })}
        </Text>
      </View>
      {/* Saved in the encrypted MMKV file, so the next start uses it too (applied in
          app/_layout.tsx once the storage is open). */}
      <LanguageSwitch onChange={(language) => saveLanguage(keyValueStorage(), language)} />
      <View style={{ alignSelf: 'stretch', paddingHorizontal: spacing.lg, gap: spacing.md }}>
        {/* push: Back from the scanner returns here. */}
        <Button label={t('home.scan')} onPress={() => router.push('/scan')} />
        <Button
          variant="outlined"
          label={t('home.history')}
          onPress={() => router.push('/history')}
        />
        <Button
          variant="outlined"
          label={t('session.signOut')}
          onPress={() => void sessionStore.signOut()}
        />
        {/* Dev builds only: the fault switch (app/faults.tsx). Last, away from the real actions. */}
        {__DEV__ && (
          <Button
            variant="outlined"
            label={t('dev.faults.title')}
            onPress={() => router.push('/faults')}
          />
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  who: { alignItems: 'center' },
});
