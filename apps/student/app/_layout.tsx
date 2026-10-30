// The root layout: Expo Router renders it around every screen. It holds the app-wide providers
// and the navigator; screens are the other files in app/.
// First import: creates the i18next instance (device language) before any screen renders.
// No <I18nextProvider> needed: createI18n registers the instance with react-i18next.
import '@/i18n';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useDevtools } from '@/devtools/useDevtools';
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
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <ThemedStack />
      </ThemeProvider>
    </QueryClientProvider>
  );
}

// A separate component because useTheme() must run inside <ThemeProvider>.
function ThemedStack() {
  const { colors } = useTheme();
  return (
    <>
      {/* Dark icons and text in the status bar, readable on our light surface. */}
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.surface },
        }}
      />
    </>
  );
}
