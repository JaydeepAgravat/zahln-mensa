// The root layout: Expo Router renders it around every screen. It holds the app-wide providers
// and the navigator; screens are the other files in app/.
// First import: creates the i18next instance (device language) before any screen renders.
// No <I18nextProvider> needed: createI18n registers the instance with react-i18next.
import { applySavedLanguage } from '@/i18n';
import { ThemeProvider, useTheme } from '@mensa/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useKeepAwake } from 'expo-keep-awake';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useDevtools } from '@/devtools/useDevtools';
import { mmkvInstance, prepareStorage } from '@/storage/appStorage';

// The storage gate, in its simplest form: the till's MMKV has no key to fetch first, so opening
// it is synchronous. Done here, when this file loads and before the first render, so the saved
// language is in place before any screen draws a word (the student app has to wait for
// SecureStore instead and shows a start screen meanwhile).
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
