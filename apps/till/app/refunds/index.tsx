// "/refunds": the payments a cashier can refund. Without a search: today's confirmed payments of
// THIS till (since midnight in Berlin), newest first, page by page. With a search: this till's
// payments whose id, order id or payer id starts with the text, any day, any status. A tap opens
// the payment (/refunds/<id>). Only reachable when signed in (the guard in app/_layout.tsx).
//
// No polling: a list of today's payments changes when someone sells (that is this very till,
// and the cashier is here, not there) or refunds (on the detail screen, which marks this list
// stale when it does). Pull to refresh reads it again by hand.
import { paymentsQuery, queryKeys } from '@mensa/api';
import { formatCents } from '@mensa/domain';
import { moneyLocaleFor, pickLanguage, useTranslation, type Language } from '@mensa/i18n';
import { paymentStatus, refundStatus } from '@mensa/tokens';
import { Button, StateMessage, StatusChip, useTheme } from '@mensa/ui';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { replaceEqualDeep, useInfiniteQuery } from '@tanstack/react-query';
import { useFocusEffect, useRouter } from 'expo-router';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ListRenderItem,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { paymentTime, refundRowLabel } from '@/a11y/labels';
import { api, serverClock } from '@/api';
import { TopBar } from '@/menu/TopBar';
import { startOfTodayBerlin } from '@/refunds/berlinTime';
import type { SavedRefundIntent } from '@/refunds/intentStore';
import {
  flattenRows,
  mergeRefundPages,
  refundsListFilters,
  toRefundPage,
  type RefundPage,
  type RefundPages,
  type RefundRow as Row,
} from '@/refunds/list';
import { useSession } from '@/session/useSession';
import { refundIntentStore } from '@/storage/appStorage';

/** How long typing must pause before the search is sent: one request per word, not per key. */
const SEARCH_DEBOUNCE_MS = 400;
const SEARCH_LABEL_ID = 'refunds-search-label';

export default function Refunds() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const router = useRouter();
  const session = useSession();
  // The guard only shows this screen while signed in; the check is for TypeScript.
  if (session.status !== 'signedIn') return null;
  const { user } = session.session;
  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.surface }]}>
      <TopBar
        title={user.displayName}
        subtitle={t('till.refunds.title')}
        action={{
          label: t('till.refunds.toMenu'),
          onPress: () => (router.canGoBack() ? router.back() : router.replace('/')),
        }}
      />
      {/* A cashier account always has a till; the check is for TypeScript (tillId may be null). */}
      {typeof user.tillId === 'string' && (
        <RefundsList tillId={user.tillId} owner={session.username} />
      )}
    </SafeAreaView>
  );
}

function RefundsList({ tillId, owner }: { tillId: string; owner: string }) {
  const { t, i18n } = useTranslation();
  const { colors, spacing, type } = useTheme();
  const router = useRouter();
  const language = pickLanguage([i18n.language]);
  const [text, setText] = useState('');
  const search = useDebounced(text, SEARCH_DEBOUNCE_MS);
  // Server time, so a tablet clock that is off cannot move "today". Rounded down to Berlin
  // midnight: the filters and the rows' "is it today?" then change once a day, so the query
  // key and the memoised rows stay the same all day.
  const dayMs = Date.parse(startOfTodayBerlin(serverClock.now()));
  const filters = refundsListFilters(tillId, search, dayMs);
  const searching = 'q' in filters;

  const list = useInfiniteQuery({
    // ['payments', filters]. The cursor is NOT in the key: all pages of one list live under one
    // key, and TanStack passes the cursor to queryFn as `pageParam`.
    queryKey: queryKeys.payments(filters),
    queryFn: async ({ pageParam, signal }): Promise<RefundPage> => {
      const page = pageParam === undefined ? filters : { ...filters, cursor: pageParam };
      // The shared options' queryFn does the request (time limit, retries, problem+json).
      return toRefundPage(await paymentsQuery(api, page).queryFn({ signal }));
    },
    initialPageParam: undefined as string | undefined,
    // null on the last page → undefined: no next page.
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    // The version guard per row (see mergeRefundPages); replaceEqualDeep keeps unchanged rows
    // as the same objects, so a refresh that changed nothing re-renders no row.
    structuralSharing: (oldData, newData) =>
      replaceEqualDeep(
        oldData,
        mergeRefundPages(oldData as RefundPages | undefined, newData as RefundPages),
      ),
  });
  const { data, hasNextPage, isFetchingNextPage, fetchNextPage, refetch } = list;
  const rows = useMemo(() => flattenRows(data?.pages ?? []), [data]);

  const open = useCallback(
    (paymentId: string) => router.push(`/refunds/${encodeURIComponent(paymentId)}`),
    [router],
  );
  // Not wrapped in useCallback: the React Compiler memoises what it can, and the rows are
  // memo() components whose props (row, language, dayMs, open) stay the same between renders,
  // so a new renderItem re-renders no row.
  const renderItem: ListRenderItem<Row> = ({ item }) => (
    <RefundRow row={item} language={language} nowMs={dayMs} onPress={open} />
  );
  const loadMore = useCallback(() => {
    // FlatList may call this more than once near the end; one page at a time.
    if (hasNextPage && !isFetchingNextPage) void fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  // Pull to refresh shows its spinner only for a pull.
  const [pulling, setPulling] = useState(false);
  const onRefresh = useCallback(async () => {
    setPulling(true);
    await refetch();
    setPulling(false);
  }, [refetch]);

  function content() {
    if (data === undefined) {
      return list.isError ? (
        <StateMessage
          icon="cloud-off"
          title={t('till.refunds.loadFailed')}
          hint={t('till.refunds.loadFailedHint')}
        >
          <View style={styles.retry}>
            <Button label={t('common.retry')} onPress={() => void refetch()} />
          </View>
        </StateMessage>
      ) : (
        <View style={[styles.center, { gap: spacing.lg }]}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={[type.bodyLarge, { color: colors.onSurfaceVariant }]}>
            {t('till.refunds.loading')}
          </Text>
        </View>
      );
    }
    return (
      <FlatList
        data={rows}
        keyExtractor={(row) => row.id}
        renderItem={renderItem}
        onEndReachedThreshold={0.5}
        onEndReached={loadMore}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={pulling}
            onRefresh={() => void onRefresh()}
            colors={[colors.primary]}
            tintColor={colors.primary}
          />
        }
        ItemSeparatorComponent={() => (
          <View style={[styles.separator, { backgroundColor: colors.outlineVariant }]} />
        )}
        ListEmptyComponent={
          searching ? (
            <StateMessage
              icon="search-off"
              title={t('till.refunds.emptySearch')}
              hint={t('till.refunds.emptySearchHint')}
            />
          ) : (
            <StateMessage
              icon="receipt-long"
              title={t('till.refunds.empty')}
              hint={t('till.refunds.emptyHint')}
            />
          )
        }
        ListFooterComponent={
          <ListFooter
            hasMore={hasNextPage}
            loading={isFetchingNextPage}
            failed={list.isFetchNextPageError}
            onMore={() => void fetchNextPage()}
          />
        }
        contentContainerStyle={rows.length === 0 ? styles.grow : undefined}
      />
    );
  }

  return (
    <View style={[styles.screen, { paddingHorizontal: spacing.xl, gap: spacing.md }]}>
      <UnfinishedRefund owner={owner} onOpen={open} />
      <View style={{ gap: spacing.xs, paddingTop: spacing.md }}>
        <Text nativeID={SEARCH_LABEL_ID} style={[type.titleMedium, { color: colors.onSurface }]}>
          {t('till.refunds.searchLabel')}
        </Text>
        <View style={[styles.searchRow, { gap: spacing.md }]}>
          <TextInput
            value={text}
            onChangeText={setText}
            accessibilityLabel={t('till.refunds.searchLabel')}
            accessibilityLabelledBy={SEARCH_LABEL_ID}
            accessibilityHint={t('till.refunds.searchHint')}
            placeholder={t('till.refunds.searchPlaceholder')}
            placeholderTextColor={colors.onSurfaceVariant}
            // Ids are lower-case: no capital first letter, no autocorrect, no suggestions.
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
            spellCheck={false}
            returnKeyType="search"
            style={[
              styles.search,
              {
                borderColor: colors.outline,
                color: colors.onSurface,
                paddingHorizontal: spacing.lg,
                fontSize: type.bodyLarge.fontSize,
              },
            ]}
          />
          {text !== '' && (
            <View style={styles.clear}>
              <Button
                variant="outlined"
                label={t('till.refunds.clearSearch')}
                onPress={() => setText('')}
              />
            </View>
          )}
        </View>
        <Text style={[type.bodyMedium, { color: colors.onSurfaceVariant }]}>
          {t('till.refunds.searchHint')}
        </Text>
      </View>
      <Text accessibilityRole="header" style={[type.titleLarge, { color: colors.onSurface }]}>
        {searching ? t('till.refunds.searchResults', { q: filters.q }) : t('till.refunds.today')}
      </Text>
      <View style={styles.screen}>{content()}</View>
    </View>
  );
}

/** `value`, but only after it has stayed the same for `ms`. */
function useDebounced(value: string, ms: number): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

interface RefundRowProps {
  row: Row;
  language: Language;
  /** Any instant of today (Berlin): rows of today show the time only. */
  nowMs: number;
  onPress: (paymentId: string) => void;
}

/**
 * One payment: time | group and payer | amount, and under the amount what was refunded. One
 * element for screen readers with one sentence (refundRowLabel). memo: a row re-renders only
 * when its own data (or the language) changes, not when another page arrives.
 */
const RefundRow = memo(function RefundRow({ row, language, nowMs, onPress }: RefundRowProps) {
  const { t } = useTranslation();
  const { colors, spacing, type } = useTheme();
  const locale = moneyLocaleFor(language);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={refundRowLabel(row, t, language, nowMs)}
      accessibilityHint={t('till.refunds.rowHint')}
      onPress={() => onPress(row.id)}
      style={({ pressed }) => [
        styles.row,
        { paddingVertical: spacing.md, gap: spacing.lg },
        pressed && { backgroundColor: colors.surfaceContainer },
      ]}
    >
      <Text style={[type.titleMedium, styles.time, { color: colors.onSurface }]}>
        {paymentTime(row.createdAt, language, nowMs)}
      </Text>
      <View style={styles.who}>
        <Text style={[type.bodyLarge, { color: colors.onSurface }]}>
          {t(`priceGroup.${row.priceGroup}`)}
        </Text>
        <Text numberOfLines={1} style={[type.bodyMedium, { color: colors.onSurfaceVariant }]}>
          {row.payerName} · {row.id}
        </Text>
      </View>
      {row.status !== 'confirmed' && <StatusChip status={paymentStatus[row.status]} />}
      {row.pendingRefundAmountCents > 0 && <StatusChip status={refundStatus.pending} />}
      <View style={styles.money}>
        <Text style={[type.titleMedium, styles.amount, { color: colors.onSurface }]}>
          {formatCents(row.amountCents, locale)}
        </Text>
        {row.refundedAmountCents > 0 && (
          <Text style={[type.bodyMedium, styles.amount, { color: colors.onSurfaceVariant }]}>
            {t('till.refunds.refunded', { amount: formatCents(row.refundedAmountCents, locale) })}
          </Text>
        )}
      </View>
      <MaterialIcons
        name="chevron-right"
        size={24}
        color={colors.onSurfaceVariant}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      />
    </Pressable>
  );
});

/**
 * A refund of this cashier that was sent but not confirmed (the cashier left its screen, or
 * the app restarted on another screen): a way back to it. Read again whenever the list comes
 * into focus, so it disappears once the detail has cleared it.
 */
function UnfinishedRefund({ owner, onOpen }: { owner: string; onOpen: (id: string) => void }) {
  const { t, i18n } = useTranslation();
  const { colors, spacing, type } = useTheme();
  const locale = moneyLocaleFor(pickLanguage([i18n.language]));
  const [saved, setSaved] = useState<SavedRefundIntent | null>(() => refundIntentStore().read());
  useFocusEffect(
    useCallback(() => {
      setSaved(refundIntentStore().read());
    }, []),
  );
  if (saved === null || saved.owner !== owner) return null;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => onOpen(saved.paymentId)}
      style={({ pressed }) => [
        styles.banner,
        {
          backgroundColor: colors.warningContainer,
          padding: spacing.md,
          gap: spacing.md,
          marginTop: spacing.md,
        },
        pressed && { opacity: 0.88 },
      ]}
    >
      <MaterialIcons
        name="hourglass-empty"
        size={24}
        color={colors.onWarningContainer}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      />
      <Text style={[type.bodyLarge, styles.grow1, { color: colors.onWarningContainer }]}>
        {t('till.refunds.unfinished', {
          amount: formatCents(saved.amountCents, locale),
          id: saved.paymentId,
        })}
      </Text>
      <Text style={[type.labelLarge, { color: colors.onWarningContainer }]}>
        {t('till.refunds.unfinishedOpen')}
      </Text>
    </Pressable>
  );
}

interface ListFooterProps {
  hasMore: boolean;
  loading: boolean;
  failed: boolean;
  onMore: () => void;
}

/** Below the last row: "Load more" (also when the end is reached by scrolling), a spinner, a retry. */
function ListFooter({ hasMore, loading, failed, onMore }: ListFooterProps) {
  const { t } = useTranslation();
  const { colors, spacing } = useTheme();
  if (loading) {
    return (
      <ActivityIndicator
        accessibilityLabel={t('till.refunds.loadingMore')}
        color={colors.primary}
        style={{ padding: spacing.lg }}
      />
    );
  }
  if (!hasMore && !failed) return null;
  return (
    <View style={[styles.more, { padding: spacing.lg }]}>
      <Button
        variant="outlined"
        label={failed ? t('common.retry') : t('till.refunds.loadMore')}
        onPress={onMore}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  retry: { alignSelf: 'center', minWidth: 200 },
  grow: { flexGrow: 1 },
  grow1: { flex: 1 },
  searchRow: { flexDirection: 'row', alignItems: 'center' },
  search: { flex: 1, minHeight: 56, borderWidth: 1, borderRadius: 4 },
  clear: { minWidth: 160 },
  separator: { height: StyleSheet.hairlineWidth },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 64 },
  time: { width: 150, fontVariant: ['tabular-nums'] },
  who: { flex: 1 },
  money: { alignItems: 'flex-end', minWidth: 140 },
  amount: { fontVariant: ['tabular-nums'] },
  banner: { flexDirection: 'row', alignItems: 'center', borderRadius: 12 },
  more: { alignSelf: 'center', minWidth: 240 },
});
