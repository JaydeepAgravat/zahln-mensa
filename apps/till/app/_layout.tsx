// The root layout: Expo Router renders it around every screen. It holds the app-wide providers
// and the navigator; screens are the other files in app/.
// First import: creates the i18next instance (device language) before any screen renders.
// No <I18nextProvider> needed: createI18n registers the instance with react-i18next.
import { applySavedLanguage } from '@/i18n';
import { useTranslation } from '@mensa/i18n';
import { ThemeProvider, useTheme } from '@mensa/ui';
import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useKeepAwake } from 'expo-keep-awake';
import { Stack, usePathname, useRootNavigationState, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef } from 'react';
import { ActivityIndicator, AppState, Platform, StyleSheet, Text, View } from 'react-native';
import { serverClock, sessionStore } from '@/api';
import { useDevtools } from '@/devtools/useDevtools';
import { resumeDecision } from '@/order/resume';
import { orderFlow } from '@/order/useOrderIntent';
import { resumePaymentId } from '@/refunds/screen';
import { useSession } from '@/session/useSession';
import {
  mmkvInstance,
  orderIntentStore,
  prepareStorage,
  refundIntentStore,
} from '@/storage/appStorage';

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
  // suppressDeactivateWarnings: the browser grants a wake lock asynchronously and only to a
  // visible tab. If this layout unmounts first (a reload while the request is pending, or a
  // hidden tab that never got one), the release would throw "has not activated yet" as an
  // unhandled rejection: an error overlay in dev, noise in the console in the build, and
  // nothing to do about it. Releasing a lock that was never granted is fine to ignore.
  useKeepAwake(undefined, { suppressDeactivateWarnings: true });
  // Once at start: sign the remembered cashier in again, or decide that nobody is signed in.
  useEffect(() => {
    void sessionStore.restore();
  }, []);
  useAppFocus();
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <ThemedStack />
      </ThemeProvider>
    </QueryClientProvider>
  );
}

/**
 * Tells TanStack Query whether the app is in the foreground (as in the student app). React
 * Native has no browser "window focus", so without this TanStack thinks the app is always
 * focused, and coming back to the app never reads anything again:
 * - back in the foreground, every query on screen that is stale is read at once (TanStack's
 *   refetchOnWindowFocus): the menu after an hour, the order after 5 s;
 * - in the background, polls pause, EXCEPT the order poll, which sets
 *   refetchIntervalInBackground (see app/order/[id].tsx): a till must never stop watching an
 *   order, and Android once reported "background" for the dev menu and never "active" again.
 * Native only: in a browser TanStack already listens to the page's own visibilitychange
 * event, and AppState there would only add a second source for the same thing.
 */
function useAppFocus(): void {
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const subscription = AppState.addEventListener('change', (state) => {
      focusManager.setFocused(state === 'active');
    });
    return () => subscription.remove();
  }, []);
}

/**
 * After a sign-out, drops everything TanStack holds in memory (the mensas, menus and orders):
 * the next cashier to sign in on this till must not see them, not even for the moment a
 * refetch takes. The order flow goes back to idle too; its intent stays on disk for its owner.
 */
function useForgetDataOnSignOut(signedOut: boolean): void {
  useEffect(() => {
    if (!signedOut) return;
    queryClient.clear();
    orderFlow.reset();
  }, [signedOut]);
}

/**
 * Resume after a kill (PLAN 4.2): once a cashier is signed in, an order intent of THIS cashier
 * on disk is continued instead of forgotten (resume.ts decides):
 * - the 201 had arrived (an order id is saved): RESUME, and open that order's screen again.
 *   The screen fetches the order (the cache is empty after a restart); open counts down from
 *   its expiresAt (the countdown goes on where it was), paying and paid show as such.
 * - the tablet died while the POST was out (no order id): RING_UP again with the SAVED key and
 *   items. The menu's useOrderIntent sends the same POST; the server answers a key it knows with
 *   the order it already made (201, Idempotent-Replayed), or makes it now, once.
 * - an unsent intent older than an order's lifetime: dropped.
 * Runs at start and after every sign-in; the storage is already open (prepareStorage above).
 */
function useResumeOrder(username: string | null): void {
  const router = useRouter();
  // Where the app opened. On the web a reload of /order/<id> already shows that order; pushing
  // it again would stack a second copy (tried: "Cancel order" then went back to the first).
  const pathname = usePathname();
  // The navigator must exist before we navigate; its state has a key once it is mounted.
  const navigatorReady = useRootNavigationState()?.key !== undefined;
  // The cashier we already checked for, so a re-render does not push the QR screen twice.
  const checkedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!navigatorReady || username === null) return;
    if (checkedFor.current === username) return;
    checkedFor.current = username;
    const store = orderIntentStore();
    const decision = resumeDecision(store.read(), username, serverClock.now());
    switch (decision.kind) {
      case 'showOrder':
        // The flow waits for that order's first read (resuming); the screen's poll sends it,
        // and the order's status decides: open, paying, paid or expired. A paid order shows
        // its result again, because its intent stays on disk until "New order".
        orderFlow.dispatch({ type: 'RESUME', orderId: decision.orderId });
        // push, not replace: the menu stays underneath, and "New order" goes back to it.
        if (pathname !== `/order/${decision.orderId}`) router.push(`/order/${decision.orderId}`);
        return;
      case 'replay':
        orderFlow.dispatch({
          type: 'RING_UP',
          items: decision.saved.items,
          key: decision.saved.key,
        });
        return;
      case 'drop':
        store.clear();
        return;
      case 'none':
        return;
    }
  }, [navigatorReady, username, router, pathname]);
}

/**
 * Resume a refund after a kill (S5): once a cashier is signed in, a refund intent of THIS
 * cashier on disk opens that payment's refund screen, which continues it (src/refunds/screen.ts
 * decides how: the same POST again with the saved key, or following the refund it already
 * made). The intent is cleared by that screen once the refund is settled, never here.
 * Runs at start and after every sign-in, after useResumeOrder (so a resumed refund is on top).
 */
function useResumeRefund(username: string | null): void {
  const router = useRouter();
  const pathname = usePathname();
  const navigatorReady = useRootNavigationState()?.key !== undefined;
  // The cashier we already checked for, so a re-render does not push the screen twice.
  const checkedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!navigatorReady || username === null) return;
    if (checkedFor.current === username) return;
    checkedFor.current = username;
    const paymentId = resumePaymentId(refundIntentStore().read(), username);
    if (paymentId === null) return;
    const href = `/refunds/${paymentId}` as const;
    // On the web a reload of that page already shows it; a second copy would stack.
    if (pathname !== href) router.push(href);
  }, [navigatorReady, username, router, pathname]);
}

// A separate component because useTheme() must run inside <ThemeProvider>.
function ThemedStack() {
  const { colors } = useTheme();
  const session = useSession();
  useForgetDataOnSignOut(session.status === 'signedOut');
  useResumeOrder(session.status === 'signedIn' ? session.username : null);
  useResumeRefund(session.status === 'signedIn' ? session.username : null);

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
          {/* No iOS swipe-back: the QR screen is left only through "New order" / "Cancel
              order", which also forget the order (Android's Back is caught in the screen). */}
          <Stack.Screen name="order/[id]" options={{ gestureEnabled: false }} />
          {/* Refunds: the list and one payment. Back (and the swipe) are fine here: a refund
              that is out stays on disk and the list offers the way back to it. */}
          <Stack.Screen name="refunds/index" />
          <Stack.Screen name="refunds/[paymentId]" />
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
