// "/history": the student's payments, newest first, page by page. Only reachable when signed in
// (the guard in app/_layout.tsx). A payment still being checked shows as a yellow "Pending" row.
// A fresh one (made minutes ago, not flagged by the server) is read again on its own until the
// server decides (useFreshPendingPolls); an old one is not, since only the finance team can
// move it. A banner on top says which case it is, and leads back to the unfinished payment,
// if the phone has one (src/history/banner.ts).
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { pickLanguage, useTranslation } from '@mensa/i18n';
import { Button, StateMessage, useTheme } from '@mensa/ui';
import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type ListRenderItem,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { formatDateTime } from '@/format/dateTime';
import { serverClock } from '@/api';
import { bannerFor, unfinishedIntent, type Banner } from '@/history/banner';
import { flattenPages, type HistoryRow } from '@/history/pages';
import { PaymentRow, rowHeight } from '@/history/PaymentRow';
import { polledIds, splitPending } from '@/history/pending';
import { useFreshPendingPolls } from '@/history/useFreshPendingPolls';
import { useHistory } from '@/history/useHistory';
import { resumeTarget } from '@/pay/resume';
import { devMetric } from '@/perf/marks';
import { buildPayHref } from '@/scan/orderCode';
import { useSession } from '@/session/useSession';
import { intentStore } from '@/storage/appStorage';

export default function History() {
  const { t } = useTranslation();
  const session = useSession();
  return (
    <SafeAreaView edges={['bottom']} style={styles.screen}>
      <Stack.Screen options={{ title: t('history.title') }} />
      {/* The guard only shows this screen while signed in; the check is for TypeScript and
          for the one render between a sign-out and the guard acting on it. */}
      {session.status === 'signedIn' && <HistoryList username={session.username} />}
    </SafeAreaView>
  );
}

function HistoryList({ username }: { username: string }) {
  const { t, i18n } = useTranslation();
  const { colors, type } = useTheme();
  const router = useRouter();
  const language = pickLanguage([i18n.language]);
  const history = useHistory(username);
  const { data, hasNextPage, isFetchingNextPage, fetchNextPage, refetch } = history;
  // Recomputed only when the data changes (a read), not on every render.
  const rows = useMemo(() => flattenPages(data?.pages ?? []), [data]);
  const intent = unfinishedIntent(rows, useSavedIntent(username));
  // Server time, so a phone clock that is days off cannot make every row "old" (no polls) or
  // "fresh" (polls for a payment stuck since last week). Each poll's answer re-renders the
  // screen, so a row that crosses the 30-minute line is re-sorted on the next answer.
  const { fresh, old } = splitPending(rows, serverClock.now());
  useFreshPendingPolls(polledIds(fresh));

  // The text-size setting, from useWindowDimensions (not PixelRatio.getFontScale()) because
  // this hook re-renders the screen when the user changes it while the app is open.
  const { fontScale } = useWindowDimensions();
  const height = rowHeight(fontScale);
  // Every row is `height` tall, so the list knows where row N is without measuring:
  // offset = height × N. Scrolling far (or to the end) then needs no layout pass of the rows
  // in between, which is what makes a long list cheap on a low-end phone.
  const getItemLayout = useCallback(
    (_: ArrayLike<HistoryRow> | null | undefined, index: number) => ({
      length: height,
      offset: height * index,
      index,
    }),
    [height],
  );
  const openPayment = useCallback(
    (paymentId: string) => router.push(`/history/${encodeURIComponent(paymentId)}`),
    [router],
  );
  const renderItem = useCallback<ListRenderItem<HistoryRow>>(
    ({ item }) => (
      <PaymentRow row={item} language={language} height={height} onPress={openPayment} />
    ),
    [language, height, openPayment],
  );

  // Pull to refresh shows its spinner only for a pull, not for the polls of single payments.
  const [pulling, setPulling] = useState(false);
  const onRefresh = useCallback(async () => {
    setPulling(true);
    // Reads every loaded page again, from page 1 (an infinite query refetches as a whole,
    // so the pages and their cursors stay consistent with each other).
    await refetch();
    setPulling(false);
  }, [refetch]);

  const onEndReached = useCallback(() => {
    // FlatList may call this more than once near the end; only one page at a time.
    if (hasNextPage && !isFetchingNextPage) void fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  // Perf (dev only): how many rows the list holds, each time a page load changes the count.
  // Keyed on the count, not the data: the polls of a pending payment rewrite the data every
  // few seconds and would fill the log with the same number.
  const rowCount = data === undefined ? null : rows.length;
  useEffect(() => {
    if (rowCount !== null) devMetric('history:rows', rowCount);
  }, [rowCount]);

  // No rows to show yet: the first read is running, or it failed with nothing cached.
  if (data === undefined) {
    return history.isError ? (
      <StateMessage
        icon="cloud-off"
        title={t('history.loadFailed')}
        hint={t('history.loadFailedHint')}
      >
        <Button
          label={t('common.retry')}
          disabled={history.isFetching}
          onPress={() => void refetch()}
        />
      </StateMessage>
    ) : (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  const orderId = intent === null ? null : intent.orderId;
  return (
    <View style={styles.screen}>
      {/* Outside the FlatList on purpose: a list header would shift every row's offset, and
          getItemLayout would have to know its height. */}
      <HistoryBanner
        banner={bannerFor(fresh, old, intent)}
        onOpen={orderId === null ? null : () => router.push(buildPayHref(orderId))}
      />
      {history.isRefetchError && (
        // The cached (or older) list is still shown; this says it may be out of date.
        <Text
          accessibilityLiveRegion="polite"
          style={[type.bodyMedium, styles.notice, { color: colors.onSurfaceVariant }]}
        >
          {t('history.refreshFailed', {
            time: formatDateTime(new Date(history.dataUpdatedAt).toISOString(), language),
          })}
        </Text>
      )}
      <FlatList
        data={rows}
        keyExtractor={(row) => row.id}
        renderItem={renderItem}
        getItemLayout={getItemLayout}
        // About one screen of rows on the first render, the rest as they scroll into view.
        initialNumToRender={10}
        // Rows kept rendered: the visible screen plus 2 screens above and 2 below (default 21).
        // Fewer rendered rows = less memory on a 2 GB phone; fixed heights make it safe.
        windowSize={5}
        // Android: rows far off screen are detached from the native view tree. On iOS it is
        // known to cause blank rows, and iOS phones handle the views well anyway.
        removeClippedSubviews={Platform.OS === 'android'}
        // Ask for the next page when the end is half a screen away, so it is usually there
        // before the student reaches it.
        onEndReachedThreshold={0.5}
        onEndReached={onEndReached}
        refreshControl={
          <RefreshControl
            refreshing={pulling}
            onRefresh={() => void onRefresh()}
            colors={[colors.primary]}
            tintColor={colors.primary}
          />
        }
        ListEmptyComponent={<EmptyHistory />}
        ListFooterComponent={
          <ListFooter
            loading={isFetchingNextPage}
            failed={history.isFetchNextPageError}
            onRetry={() => void fetchNextPage()}
          />
        }
        // The empty state fills the screen and centres itself.
        contentContainerStyle={rows.length === 0 ? styles.grow : undefined}
      />
    </View>
  );
}

/**
 * This user's unfinished pay intent, read again every time the screen comes into focus (back
 * from the pay screen, which clears the intent when the payment is final). A plain read on
 * mount would keep showing "still being checked" after the resume finished.
 */
function useSavedIntent(username: string) {
  const [saved, setSaved] = useState(() => intentStore().read());
  useFocusEffect(
    useCallback(() => {
      setSaved(intentStore().read());
    }, []),
  );
  // Only the owner's intent (as for resume after a kill).
  return saved !== null && resumeTarget(saved, username) !== null ? saved.intent : null;
}

interface HistoryBannerProps {
  banner: Banner;
  /** Opens the unfinished payment's pay screen; null when the phone has none. */
  onOpen: (() => void) | null;
}

/**
 * The banner bannerFor picked:
 * - yourPayment / freshPending: yellow with the pending icon, never green, never red: "n
 *   payments still being checked". yourPayment is a button back to the pay screen; freshPending
 *   adds "This list updates by itself", which is true: those rows are polled.
 * - oldPending: the neutral surface card, not the warning colours: nothing is happening right
 *   now and nothing the student can do here. No promise of updates (these rows are not
 *   polled); it says where to get help instead.
 */
function HistoryBanner({ banner, onOpen }: HistoryBannerProps) {
  const { t } = useTranslation();
  const { colors, spacing, type } = useTheme();
  if (banner.kind === 'none') return null;
  const old = banner.kind === 'oldPending';
  const foreground = old ? colors.onSurface : colors.onWarningContainer;
  const title = old
    ? t('history.oldPending', { count: banner.count })
    : t('history.checking', { count: banner.count });
  const hint =
    banner.kind === 'oldPending'
      ? t('history.oldPendingHint')
      : banner.kind === 'freshPending'
        ? t('history.checkingWait')
        : null;
  const tappable = banner.kind === 'yourPayment' && onOpen !== null;
  const content = (
    <>
      <MaterialIcons
        name={old ? 'schedule' : 'hourglass-empty'}
        size={24}
        color={foreground}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      />
      <View style={styles.bannerText}>
        <Text style={[type.titleMedium, { color: foreground }]}>{title}</Text>
        {hint !== null && (
          <Text style={[type.bodyMedium, { color: old ? colors.onSurfaceVariant : foreground }]}>
            {hint}
          </Text>
        )}
      </View>
      {tappable && (
        <MaterialIcons
          name="chevron-right"
          size={24}
          color={foreground}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        />
      )}
    </>
  );
  const style = [
    styles.banner,
    {
      backgroundColor: old ? colors.surfaceContainer : colors.warningContainer,
      padding: spacing.md,
      gap: spacing.md,
    },
  ];
  // A button only when there is somewhere to go; otherwise plain text that is read out when
  // it appears (a polite live region).
  return tappable ? (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={t('history.checkingOpenHint')}
      onPress={onOpen}
      style={({ pressed }) => [style, pressed && { opacity: 0.88 }]}
    >
      {content}
    </Pressable>
  ) : (
    <View accessible accessibilityLiveRegion="polite" style={style}>
      {content}
    </View>
  );
}

function EmptyHistory() {
  const { t } = useTranslation();
  const router = useRouter();
  return (
    <StateMessage icon="receipt-long" title={t('history.empty')} hint={t('history.emptyHint')}>
      <Button label={t('home.scan')} onPress={() => router.push('/scan')} />
    </StateMessage>
  );
}

interface ListFooterProps {
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
}

/** Below the last row: a spinner while the next page loads, a retry if it failed. */
function ListFooter({ loading, failed, onRetry }: ListFooterProps) {
  const { t } = useTranslation();
  const { colors, spacing } = useTheme();
  if (loading) {
    return (
      <ActivityIndicator
        accessibilityLabel={t('history.loadingMore')}
        color={colors.primary}
        style={{ padding: spacing.lg }}
      />
    );
  }
  if (failed) {
    return (
      <View style={{ padding: spacing.lg }}>
        <Button variant="outlined" label={t('common.retry')} onPress={onRetry} />
      </View>
    );
  }
  return null;
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  grow: { flexGrow: 1 },
  banner: { flexDirection: 'row', alignItems: 'center', minHeight: 56 },
  bannerText: { flex: 1, gap: 2 },
  notice: { paddingHorizontal: 16, paddingVertical: 8 },
});
