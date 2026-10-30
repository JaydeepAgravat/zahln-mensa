// Home ("/"), only reachable when signed in (see the guard in app/_layout.tsx). For now it says
// who is signed in and offers sign out; scan, pay and history arrive in the next tasks.
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useTranslation } from '@mensa/i18n';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { sessionStore } from '@/api';
import { Button } from '@/components/Button';
import { LanguageSwitch } from '@/components/LanguageSwitch';
import { useSession } from '@/session/useSession';
import { useTheme } from '@/theme';

export default function Home() {
  const { t } = useTranslation();
  const { colors, spacing, type } = useTheme();
  const session = useSession();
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
      <LanguageSwitch />
      <View style={{ alignSelf: 'stretch', paddingHorizontal: spacing.lg }}>
        <Button
          variant="outlined"
          label={t('session.signOut')}
          onPress={() => void sessionStore.signOut()}
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  who: { alignItems: 'center' },
});
