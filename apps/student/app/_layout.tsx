// The root layout: Expo Router renders it around every screen. It holds the app-wide providers
// and the navigator; screens are the other files in app/.
// First import: creates the i18next instance (device language) before any screen renders.
// No <I18nextProvider> needed: createI18n registers the instance with react-i18next.
import '@/i18n';
import { useTranslation } from '@mensa/i18n';
import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { ActivityIndicator, AppState, StyleSheet, Text, View } from 'react-native';
import { sessionStore } from '@/api';
import { useDevtools } from '@/devtools/useDevtools';
import { useSession } from '@/session/useSession';
import { mmkvInstance, prepareStorage } from '@/storage/appStorage';
import { ThemeProvider, useTheme } from '@/theme';

// One cache for the whole app, created once (outside render, so a re-render keeps it).
// retry: false because @mensa/api already retries safe requests with backoff; a second retry
// layer here would multiply the attempts. Mutations never retry by default.
const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false } },
});

export default function RootLayout() {
  const storageReady = useStorageReady();
  // Rozenite's DevTools panels in a `dev:rozenite` session; does nothing otherwise.
  useDevtools(queryClient, storageReady ? mmkvInstance() : null);
  // Once at start: sign the remembered user in again, or decide that nobody is signed in.
  useEffect(() => {
    void sessionStore.restore();
  }, []);
  useAppFocus();
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <StatusBar style="dark" />
        <ThemedStack storageReady={storageReady} />
      </ThemeProvider>
    </QueryClientProvider>
  );
}

/**
 * Opens the encrypted MMKV storage at start (its key is read from SecureStore, which is
 * async) and says when it is ready. It runs at the same time as the session restore; the app
 * waits for both before it shows any screen, so no screen can read the pay intent before the
 * storage is open.
 */
function useStorageReady(): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    // prepareStorage never rejects (it falls back to memory), so `then` always runs.
    void prepareStorage().then(() => setReady(true));
  }, []);
  return ready;
}

/**
 * Tells TanStack Query whether the app is in the foreground. React Native has no browser
 * "window focus", so without this TanStack would think the app is always focused:
 * - in the background, polling (refetchInterval) pauses instead of running blind;
 * - back in the foreground, every query on screen that is stale is read at once (that is
 *   refetchOnWindowFocus): a payment still being checked is polled immediately.
 */
function useAppFocus(): void {
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      focusManager.setFocused(state === 'active');
    });
    return () => subscription.remove();
  }, []);
}

// A separate component because useTheme() must run inside <ThemeProvider>.
function ThemedStack({ storageReady }: { storageReady: boolean }) {
  const { colors } = useTheme();
  const session = useSession();

  // Until restore() has decided and the storage is open, neither screen is right: showing
  // pick-user for a moment and then jumping to home would look like a glitch, and the pay
  // screen must be able to read the stored intent from its first render.
  if (session.status === 'restoring' || !storageReady) return <Restoring />;

  const signedIn = session.status === 'signedIn';
  return (
    // Stack.Protected (Expo Router's route guard): screens inside a guard that is false do not
    // exist in the navigator. Nobody can navigate to them, and when the guard flips (sign in,
    // sign out, a 401 unauthorized) the navigator drops them and shows the first allowed screen.
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.surface },
        // For the screens that turn the header on (scan, pay): our colours, not the platform's.
        headerStyle: { backgroundColor: colors.surface },
        headerTintColor: colors.primary,
        headerTitleStyle: { color: colors.onSurface },
        headerShadowVisible: false,
        // iOS would label the back button with the previous route's name ("index"); the
        // chevron alone is clear, and VoiceOver still reads it as "Back".
        headerBackButtonDisplayMode: 'minimal',
      }}
    >
      <Stack.Protected guard={signedIn}>
        <Stack.Screen name="index" />
        {/* A native header gives scan and pay a back button and a title that screen readers
            announce as a heading; each screen sets its own (translated) title. */}
        <Stack.Screen name="scan" options={{ headerShown: true }} />
        <Stack.Screen name="pay" options={{ headerShown: true }} />
        {/* Full screen, no header: the only way on is its "Back to home" button. */}
        <Stack.Screen name="update-required" />
      </Stack.Protected>
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="(auth)/pick-user" />
      </Stack.Protected>
    </Stack>
  );
}

/** The short wait at start while the remembered user is signed in again. */
function Restoring() {
  const { t } = useTranslation();
  const { colors, spacing, type } = useTheme();
  return (
    <View style={[styles.center, { backgroundColor: colors.surface, gap: spacing.lg }]}>
      <ActivityIndicator size="large" color={colors.primary} />
      <Text style={[type.bodyLarge, { color: colors.onSurfaceVariant }]}>
        {t('session.restoring')}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
