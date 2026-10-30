// The start screen when nobody is signed in: one big button per seeded payer account.
// "(auth)" is a route group: the folder name groups the file but is not part of the URL
// (this screen is "/pick-user"). The guard in app/_layout.tsx decides when it is shown.
import { useTranslation } from '@mensa/i18n';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { sessionStore } from '@/api';
import { Button } from '@/components/Button';
import { describeSignInFailure, type SignInError } from '@/session/signInError';
import { SEEDED_USERS, type SeededUser } from '@/session/store';
import { useTheme } from '@/theme';

export default function PickUser() {
  const { t } = useTranslation();
  const { colors, spacing, type } = useTheme();
  // Which account is signing in right now (null: none), and the last failure with its account.
  const [busy, setBusy] = useState<SeededUser | null>(null);
  const [failed, setFailed] = useState<{ user: SeededUser; error: SignInError } | null>(null);

  async function signIn(user: SeededUser) {
    setBusy(user);
    setFailed(null);
    const result = await sessionStore.signIn(user);
    // On success there is nothing to do here: the store changes, the guard in _layout.tsx
    // swaps this screen for home, and this component goes away.
    if (!result.ok) setFailed({ user, error: describeSignInFailure(result.failure) });
    setBusy(null);
  }

  function errorText(error: SignInError): string {
    switch (error.kind) {
      case 'wrongCredentials':
        return t('pickUser.error.wrongCredentials');
      case 'offline':
        return t('pickUser.error.offline');
      case 'problem':
        return t('pickUser.error.problem', { code: error.code });
    }
  }

  return (
    <SafeAreaView style={[styles.screen, { padding: spacing.lg, gap: spacing.xl }]}>
      <View style={{ gap: spacing.sm }}>
        <Text accessibilityRole="header" style={[type.headlineSmall, { color: colors.onSurface }]}>
          {t('pickUser.title')}
        </Text>
        <Text style={[type.bodyLarge, { color: colors.onSurfaceVariant }]}>
          {t('pickUser.subtitle')}
        </Text>
      </View>

      <View style={{ gap: spacing.md }}>
        {SEEDED_USERS.map((user) => (
          <Button
            key={user}
            label={t(`role.${user}`)}
            // Disabled while any sign-in runs, so two taps cannot start two logins; the one
            // signing in is also "busy" for screen readers.
            disabled={busy !== null}
            busy={busy === user}
            onPress={() => void signIn(user)}
          />
        ))}
      </View>

      {busy !== null && (
        // Read out when it appears: after the double tap, the focus is still on the button.
        <View accessibilityLiveRegion="polite" style={[styles.row, { gap: spacing.sm }]}>
          <ActivityIndicator color={colors.primary} />
          <Text style={[type.bodyMedium, { color: colors.onSurfaceVariant }]}>
            {t('pickUser.signingIn')}
          </Text>
        </View>
      )}

      {failed !== null && (
        // accessibilityLiveRegion (Android) / the alert role (iOS): read out when it appears.
        <View
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          style={{ gap: spacing.md }}
        >
          <Text style={[type.bodyMedium, { color: colors.error }]}>{errorText(failed.error)}</Text>
          {/* A wrong password stays wrong; anything else may work a moment later. */}
          {failed.error.kind !== 'wrongCredentials' && (
            <Button
              variant="outlined"
              label={t('common.retry')}
              disabled={busy !== null}
              onPress={() => void signIn(failed.user)}
            />
          )}
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
});
