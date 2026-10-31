// The till's sign-in screen: the six seeded cashier accounts as big buttons, one column per
// mensa, in landscape. "(auth)" is a route group: the folder groups the file but is not part of
// the URL (this screen is "/login"). The guard in app/_layout.tsx decides when it is shown.
//
// Picking a till is picking a cashier account: each seeded cashier works at exactly one till.
import { describeSignInFailure, type SignInError } from '@mensa/api';
import { useTranslation } from '@mensa/i18n';
import { Button, LanguageSwitch, useTheme } from '@mensa/ui';
import { saveLanguage } from '@mensa/ui/storage';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { sessionStore } from '@/api';
import { cashiersByMensa, TEST_PASSWORD, type SeededCashier } from '@/session/seededCashiers';
import { keyValueStorage } from '@/storage/appStorage';

// Computed once: the list is a constant.
const GROUPS = cashiersByMensa();

export default function Login() {
  const { t } = useTranslation();
  const { colors, spacing, type } = useTheme();
  // Which account is signing in right now (null: none), and the last failure with its account.
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<{ username: string; error: SignInError } | null>(null);

  async function signIn(username: string) {
    setBusy(username);
    setFailed(null);
    const result = await sessionStore.signIn(username, TEST_PASSWORD);
    // On success there is nothing to do here: the store changes, the guard in _layout.tsx
    // swaps this screen for the menu, and this component goes away.
    if (!result.ok) setFailed({ username, error: describeSignInFailure(result.failure) });
    setBusy(null);
  }

  function errorText(error: SignInError): string {
    switch (error.kind) {
      case 'wrongCredentials':
        return t('till.login.error.wrongCredentials');
      case 'offline':
        return t('till.login.error.offline');
      case 'problem':
        return t('till.login.error.problem', { code: error.code });
    }
  }

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.surface }]}>
      {/* Scrolls only if it must (a small browser window, very large text). */}
      <ScrollView
        contentContainerStyle={[styles.content, { padding: spacing.xl, gap: spacing.xl }]}
      >
        <View style={{ gap: spacing.sm }}>
          <Text
            accessibilityRole="header"
            style={[type.headlineSmall, { color: colors.onSurface }]}
          >
            {t('till.login.title')}
          </Text>
          <Text style={[type.bodyLarge, { color: colors.onSurfaceVariant }]}>
            {t('till.login.subtitle')}
          </Text>
        </View>

        {/* Landscape: one column per mensa, side by side, each taking a third of the width. */}
        <View style={[styles.columns, { gap: spacing.xl }]}>
          {GROUPS.map((group) => (
            <View key={group.mensaId} style={[styles.column, { gap: spacing.md }]}>
              <Text
                accessibilityRole="header"
                style={[type.titleLarge, { color: colors.onSurface }]}
              >
                {group.mensaName}
              </Text>
              {group.cashiers.map((cashier) => (
                <CashierButton
                  key={cashier.username}
                  cashier={cashier}
                  // Disabled while any sign-in runs, so two taps cannot start two logins.
                  disabled={busy !== null}
                  busy={busy === cashier.username}
                  onPress={() => void signIn(cashier.username)}
                />
              ))}
            </View>
          ))}
        </View>

        {busy !== null && (
          // Read out when it appears: after the double tap, the focus is still on the button.
          <View accessibilityLiveRegion="polite" style={[styles.row, { gap: spacing.sm }]}>
            <ActivityIndicator color={colors.primary} />
            <Text style={[type.bodyMedium, { color: colors.onSurfaceVariant }]}>
              {t('till.login.signingIn')}
            </Text>
          </View>
        )}

        {failed !== null && (
          // accessibilityLiveRegion (Android) / the alert role (iOS, web): read out when it appears.
          <View
            accessibilityRole="alert"
            accessibilityLiveRegion="polite"
            style={[styles.error, { gap: spacing.md }]}
          >
            <Text style={[type.bodyMedium, { color: colors.error }]}>
              {errorText(failed.error)}
            </Text>
            {/* A wrong password stays wrong; anything else may work a moment later. */}
            {failed.error.kind !== 'wrongCredentials' && (
              <Button
                variant="outlined"
                label={t('common.retry')}
                disabled={busy !== null}
                onPress={() => void signIn(failed.username)}
              />
            )}
          </View>
        )}

        {/* Saved in the till's MMKV (localStorage on the web), so the next start uses it too. */}
        <View style={styles.language}>
          <LanguageSwitch onChange={(language) => saveLanguage(keyValueStorage(), language)} />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

interface CashierButtonProps {
  cashier: SeededCashier;
  disabled: boolean;
  busy: boolean;
  onPress: () => void;
}

/**
 * One till as a large outlined button: "Kasse 1" big, the account name small under it (the
 * tester sees which seeded user it is). Our own Pressable rather than the shared Button: a till
 * is tapped standing, often in a hurry, so these are 72 dp high instead of 48, and they carry
 * two lines.
 */
function CashierButton({ cashier, disabled, busy, onPress }: CashierButtonProps) {
  const { t } = useTranslation();
  const { colors, spacing, type } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      // "Mensa am Campus, Kasse 1": the column header is not read with the button, so the
      // label names the mensa too. The username is left out (it repeats the same facts).
      accessibilityLabel={t('till.login.cashierA11y', {
        mensa: cashier.mensaName,
        number: cashier.tillNumber,
      })}
      accessibilityState={{ disabled, busy }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.cashier,
        { borderColor: colors.outline, paddingHorizontal: spacing.lg, gap: spacing.md },
        // M3: disabled content at 38 %; a light press feedback on every platform.
        disabled && !busy ? { opacity: 0.38 } : pressed && { opacity: 0.88 },
      ]}
    >
      <View style={styles.cashierText}>
        <Text style={[type.titleLarge, { color: colors.primary }]}>
          {t('till.login.till', { number: cashier.tillNumber })}
        </Text>
        <Text style={[type.labelMedium, { color: colors.onSurfaceVariant }]}>
          {cashier.username}
        </Text>
      </View>
      {busy && <ActivityIndicator color={colors.primary} />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { flexGrow: 1, justifyContent: 'center' },
  // flex: 1 on each column with a row parent: three equal thirds, whatever the window width.
  columns: { flexDirection: 'row', alignItems: 'flex-start' },
  column: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  error: { alignSelf: 'center', alignItems: 'center', maxWidth: 480 },
  language: { alignItems: 'center' },
  // 72 dp: well above the 48 dp minimum touch target, for a standing cashier.
  cashier: {
    minHeight: 72,
    borderWidth: 1,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
  },
  cashierText: { flex: 1 },
});
