// Home ("/"), only reachable when signed in (see the guard in app/_layout.tsx). It says who is
// signed in, starts a payment (Scan QR code) and opens the payments made so far (History).
//
// It also reads GET /config at start (the spec: "Read at app start and before paying"): a
// card when ZAHLN has paused payments, a line and Scan → update screen when this version is
// too old. While /config loads or after it failed, home looks as always: it never waits on it.
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { configQuery } from '@mensa/api';
import { useTranslation } from '@mensa/i18n';
import { Button, LanguageSwitch, useTheme } from '@mensa/ui';
import { saveLanguage } from '@mensa/ui/storage';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api, sessionStore } from '@/api';
import { config } from '@/config';
import { homeView } from '@/home/homeView';
import { configGate } from '@/pay/configGate';
import { useSession } from '@/session/useSession';
import { keyValueStorage } from '@/storage/appStorage';

export default function Home() {
  const { t } = useTranslation();
  const { colors, spacing, type } = useTheme();
  const session = useSession();
  const router = useRouter();
  // The same query key and staleTime as the pay screen: a pay screen opened within a minute
  // uses this answer without a request of its own.
  const appConfig = useQuery({ ...configQuery(api), staleTime: 60_000 });
  const { notice, scanTo } = homeView(configGate(appConfig.data, config.appVersion));
  // The guard only renders this screen while signed in; this check is for TypeScript, and
  // covers the one render in which sign out has happened and the guard has not yet acted.
  if (session.status !== 'signedIn') return null;
  const { user } = session.session;

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.surface }]}>
      {/* Scrolls only when it does not fit (a small phone with the paused card): Sign out must
          stay reachable. flexGrow + center keeps it centred whenever it fits. */}
      <ScrollView
        contentContainerStyle={[styles.content, { gap: spacing.lg, paddingVertical: spacing.lg }]}
      >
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
        <Text style={[type.bodyLarge, { color: colors.onSurfaceVariant }]}>
          {t('home.tagline')}
        </Text>
        {notice === 'updateRequired' && (
          <Text
            style={[
              type.bodyLarge,
              { color: colors.error, textAlign: 'center', paddingHorizontal: spacing.lg },
            ]}
          >
            {t('home.updateRequired')}
          </Text>
        )}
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
          {notice === 'paused' && <PausedNotice />}
          {/* push: Back from the scanner (or the update screen) returns here. */}
          <Button label={t('home.scan')} onPress={() => router.push(scanTo)} />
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
      </ScrollView>
    </SafeAreaView>
  );
}

/** ZAHLN has paused payments: the same look as the pay screen's card, in home's words. */
function PausedNotice() {
  const { t } = useTranslation();
  const { colors, spacing, type } = useTheme();
  return (
    <View
      // One block for screen readers ("Payments are paused right now. Try again …"); a polite
      // live region, so TalkBack also reads it when it appears after /config arrives.
      accessible
      accessibilityLiveRegion="polite"
      style={[styles.card, { backgroundColor: colors.errorContainer, padding: spacing.lg }]}
    >
      <View style={[styles.row, { gap: spacing.sm }]}>
        <MaterialIcons name="pause-circle-outline" size={24} color={colors.onErrorContainer} />
        <Text style={[type.titleMedium, { color: colors.onErrorContainer, flexShrink: 1 }]}>
          {t('home.paused')}
        </Text>
      </View>
      <Text style={[type.bodyMedium, { color: colors.onErrorContainer }]}>
        {t('home.pausedHint')}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { flexGrow: 1, alignItems: 'center', justifyContent: 'center' },
  who: { alignItems: 'center' },
  card: { borderRadius: 12, gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center' },
});
