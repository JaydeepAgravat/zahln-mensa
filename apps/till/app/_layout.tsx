// The root layout: Expo Router renders it around every screen. It holds the app-wide providers
// and the navigator; screens are the other files in app/.
// First import: creates the i18next instance (device language) before any screen renders.
// No <I18nextProvider> needed: createI18n registers the instance with react-i18next.
import { applySavedLanguage } from '@/i18n';
import { useTranslation } from '@mensa/i18n';
import { ThemeProvider, useTheme } from '@mensa/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useKeepAwake } from 'expo-keep-awake';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { sessionStore } from '@/api';
import { useDevtools } from '@/devtools/useDevtools';
import { useSession } from '@/session/useSession';
import { mmkvInstance, prepareStorage } from '@/storage/appStorage';

// The storage gate, in its simplest form: the till's MMKV has no key to fetch first, so opening
// it is synchronous. Done here, when this file loads and before the first render, so the saved
// language is in place before any screen draws a word (the student app has to wait for
// SecureStore instead and shows a start screen meanwhile). The session store reads the
// remembered cashier from this storage, so it must be open before restore() below.
prepareStorage();
applySavedLanguage();

// One cache for the whole app, created once (outside render, so a re-render keeps it).
// retry: false because @mensa/api already retries safe requests with backoff; a second retry
// layer here would multiply the attempts. Mutations never retry by default.
const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false } },
});

export default function RootLayout() {
  // Rozenite's DevTools panels in a `dev:rozenite` session on Android or iOS; does nothing
  // otherwise (and never on the web).
  useDevtools(queryClient, mmkvInstance());
  // A till must never dim or lock between two customers: the cashier would have to unlock it
  // with a queue waiting, and an order's QR code would vanish while a student is scanning it.
  // Held while the root layout is mounted, i.e. as long as the app is open in the foreground.
  // On Android and iOS it sets the platform's keep-screen-on flag; in a browser it asks for a
  // Screen Wake Lock (navigator.wakeLock), where the browser supports it.
  useKeepAwake();
  // Once at start: sign the remembered cashier in again, or decide that nobody is signed in.
  useEffect(() => {
    void sessionStore.restore();
  }, []);
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <ThemedStack />
      </ThemeProvider>
    </QueryClientProvider>
  );
}

/**
 * After a sign-out, drops everything TanStack holds in memory (the mensas and menus now, the
 * orders and payments from S3): the next cashier to sign in on this till must not see them, not
 * even for the moment a refetch takes.
 */
function useForgetDataOnSignOut(signedOut: boolean): void {
  useEffect(() => {
    if (signedOut) queryClient.clear();
  }, [signedOut]);
}

// A separate component because useTheme() must run inside <ThemeProvider>.
function ThemedStack() {
  const { colors } = useTheme();
  const session = useSession();
  useForgetDataOnSignOut(session.status === 'signedOut');

  // Until restore() has decided, neither screen is right: the login list for a moment and then
  // the menu would look like a glitch.
  if (session.status === 'restoring') return <Restoring />;

  const signedIn = session.status === 'signedIn';
  return (
    <>
      {/* Dark icons and text in the status bar, readable on our light surface. */}
      <StatusBar style="dark" />
      {/* No native header on any screen: the till draws its own top bar (mensa, till, language,
          sign out), which uses the landscape width better than a title bar. */}
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.surface },
        }}
      >
        {/* Stack.Protected (Expo Router's route guard): screens inside a guard that is false do
            not exist in the navigator. When the guard flips (sign in, sign out, a 401
            unauthorized) the navigator drops them and shows the first allowed screen. On the
            web this also means typing "/" into the address bar while signed out lands on the
            login. */}
        <Stack.Protected guard={signedIn}>
          <Stack.Screen name="index" />
        </Stack.Protected>
        <Stack.Protected guard={!signedIn}>
          <Stack.Screen name="(auth)/login" />
        </Stack.Protected>
      </Stack>
    </>
  );
}

/** The short wait at start while the remembered cashier is signed in again. */
function Restoring() {
  const { t } = useTranslation();
  const { colors, spacing, type } = useTheme();
  return (
    <View style={[styles.center, { backgroundColor: colors.surface, gap: spacing.lg }]}>
      <ActivityIndicator size="large" color={colors.primary} />
      <Text style={[type.bodyLarge, { color: colors.onSurfaceVariant }]}>
        {t('till.restoring')}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
