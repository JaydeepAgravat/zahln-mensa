// The root layout: Expo Router renders it around every screen. It holds the app-wide providers
// and the navigator; screens are the other files in app/.
// First import: creates the i18next instance (device language) before any screen renders.
// No <I18nextProvider> needed: createI18n registers the instance with react-i18next.
import '@/i18n';
import { useTranslation } from '@mensa/i18n';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { sessionStore } from '@/api';
import { useDevtools } from '@/devtools/useDevtools';
import { useSession } from '@/session/useSession';
import { ThemeProvider, useTheme } from '@/theme';

// One cache for the whole app, created once (outside render, so a re-render keeps it).
// retry: false because @mensa/api already retries safe requests with backoff; a second retry
// layer here would multiply the attempts. Mutations never retry by default.
const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false } },
});

export default function RootLayout() {
  // Rozenite's DevTools panels in a `dev:rozenite` session; does nothing otherwise.
  useDevtools(queryClient);
  // Once at start: sign the remembered user in again, or decide that nobody is signed in.
  useEffect(() => {
    void sessionStore.restore();
  }, []);
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <StatusBar style="dark" />
        <ThemedStack />
      </ThemeProvider>
    </QueryClientProvider>
  );
}

// A separate component because useTheme() must run inside <ThemeProvider>.
function ThemedStack() {
  const { colors } = useTheme();
  const session = useSession();

  // Until restore() has decided, neither screen is right: showing pick-user for a moment and
  // then jumping to home would look like a glitch.
  if (session.status === 'restoring') return <Restoring />;

  const signedIn = session.status === 'signedIn';
  return (
    // Stack.Protected (Expo Router's route guard): screens inside a guard that is false do not
    // exist in the navigator. Nobody can navigate to them, and when the guard flips (sign in,
    // sign out, a 401 unauthorized) the navigator drops them and shows the first allowed screen.
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.surface },
      }}
    >
      <Stack.Protected guard={signedIn}>
        <Stack.Screen name="index" />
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
