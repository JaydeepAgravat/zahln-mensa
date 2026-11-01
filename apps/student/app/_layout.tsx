// The root layout: Expo Router renders it around every screen. It holds the app-wide providers
// and the navigator; screens are the other files in app/.
// First import: creates the i18next instance (device language) before any screen renders;
// applySavedLanguage switches to the saved choice once the storage is open.
// No <I18nextProvider> needed: createI18n registers the instance with react-i18next.
import { applySavedLanguage } from '@/i18n';
import { useTranslation } from '@mensa/i18n';
import { ThemeProvider, useTheme } from '@mensa/ui';
import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Stack, useRootNavigationState, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, StyleSheet, Text, View } from 'react-native';
import { sessionStore } from '@/api';
import { useDevtools } from '@/devtools/useDevtools';
import { resumeTarget } from '@/pay/resume';
import { mark, measureStartup } from '@/perf/marks';
import { buildPayHref } from '@/scan/orderCode';
import { useSession } from '@/session/useSession';
import { intentStore, mmkvInstance, prepareStorage } from '@/storage/appStorage';

// Perf: the first JS run. The imports above have run; nothing has rendered yet.
mark('app:js-start');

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
    // The saved language is applied before `ready`, so no screen renders in the wrong one.
    void prepareStorage().then(() => {
      applySavedLanguage();
      setReady(true);
    });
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

/**
 * Resume after a kill (PLAN 4.1): once the storage is open and someone is signed in, an
 * unfinished payment of THIS user sends the app straight to its pay screen, which continues
 * it in `checking` with the saved key (resume.ts). Runs at start and again after every
 * sign-in, so an intent kept through a sign-out is picked up when its owner signs back in.
 * (Only for this case; a deep link that arrived while signed out is still lost, as in F4.)
 */
function useResumeUnfinishedPayment(username: string | null, storageReady: boolean): void {
  const router = useRouter();
  // The navigator must exist before we navigate; its state has a key once it is mounted.
  const navigatorReady = useRootNavigationState()?.key !== undefined;
  // The user we already checked for, so a re-render does not push the pay screen twice.
  const checkedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!storageReady || !navigatorReady || username === null) return;
    if (checkedFor.current === username) return;
    checkedFor.current = username;
    const orderId = resumeTarget(intentStore().read(), username);
    // push, not replace: Back from the pay screen then leads home, not out of the app.
    if (orderId !== null) router.push(buildPayHref(orderId));
  }, [storageReady, navigatorReady, username, router]);
}

/**
 * After a sign-out, drops everything TanStack holds in memory (the history pages, payments,
 * orders): the next account to sign in on this phone must not see them, not even for the
 * moment a refetch takes. The copy on disk is cleared by the session store (onSignOut).
 */
function useForgetDataOnSignOut(signedOut: boolean): void {
  useEffect(() => {
    if (signedOut) queryClient.clear();
  }, [signedOut]);
}

// A separate component because useTheme() must run inside <ThemeProvider>.
function ThemedStack({ storageReady }: { storageReady: boolean }) {
  const { colors, type } = useTheme();
  const session = useSession();
  useResumeUnfinishedPayment(session.status === 'signedIn' ? session.username : null, storageReady);
  useForgetDataOnSignOut(session.status === 'signedOut');
  const ready = session.status !== 'restoring' && storageReady;
  useAppReadyMark(ready);

  // Until restore() has decided and the storage is open, neither screen is right: showing
  // pick-user for a moment and then jumping to home would look like a glitch, and the pay
  // screen must be able to read the stored intent from its first render.
  if (!ready) return <Restoring />;

  const signedIn = session.status === 'signedIn';
  return (
    // Stack.Protected (Expo Router's route guard): screens inside a guard that is false do not
    // exist in the navigator. Nobody can navigate to them, and when the guard flips (sign in,
    // sign out, a 401 unauthorized) the navigator drops them and shows the first allowed screen.
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.surface },
        // For the screens that turn the header on (scan, pay, history): our colours, not the
        // platform's.
        headerStyle: { backgroundColor: colors.surface },
        headerTintColor: colors.primary,
        headerTitleStyle: { color: colors.onSurface },
        // Our own title view, only to mark it as a heading: Android's native header title is a
        // plain text to TalkBack (tried: "Scan to pay", no "heading"), so a screen-reader user
        // could not jump to it with heading navigation. Same words, same place, same colour.
        headerTitle: ({ children }) => (
          <Text
            accessibilityRole="header"
            numberOfLines={1}
            style={[type.titleLarge, { color: colors.onSurface }]}
          >
            {children}
          </Text>
        ),
        headerShadowVisible: false,
        // iOS would label the back button with the previous route's name ("index"); the
        // chevron alone is clear, and VoiceOver still reads it as "Back".
        headerBackButtonDisplayMode: 'minimal',
      }}
    >
      <Stack.Protected guard={signedIn}>
        <Stack.Screen name="index" />
        {/* A native header gives scan, pay and history a back button and a title that screen
            readers announce as a heading; each screen sets its own (translated) title. */}
        <Stack.Screen name="scan" options={{ headerShown: true }} />
        <Stack.Screen name="pay" options={{ headerShown: true }} />
        <Stack.Screen name="history/index" options={{ headerShown: true }} />
        <Stack.Screen name="history/[id]" options={{ headerShown: true }} />
        {/* Full screen, no header: the only way on is its "Back to home" button. */}
        <Stack.Screen name="update-required" />
        {/* The dev fault switch, declared only in dev builds and only while signed in (the
            faults act on signed-in requests). app/faults.tsx also redirects home in a release
            build, because Expo Router adds a route for every file even when it is not listed. */}
        {__DEV__ && <Stack.Screen name="faults" options={{ headerShown: true }} />}
      </Stack.Protected>
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="(auth)/pick-user" />
      </Stack.Protected>
    </Stack>
  );
}

// Module level, not a ref: once per JS run, even if the stack were mounted again.
let appReadyMarked = false;

/**
 * Perf: `app:ready` when the first real screen replaces Restoring, then the start-up measures
 * (cold-start, js-start). An effect runs after that screen is committed, so this is the moment
 * the student can see it.
 */
function useAppReadyMark(ready: boolean): void {
  useEffect(() => {
    if (!ready || appReadyMarked) return;
    appReadyMarked = true;
    mark('app:ready');
    measureStartup();
  }, [ready]);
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
