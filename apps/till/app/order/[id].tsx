// "/order/<id>": the order the cashier just rung up, for the customer to scan. Only reachable
// when signed in (the guard in app/_layout.tsx). Left: the QR code of the server's qrPayload,
// the order code to type in if the camera fails, and the time left. Right: what was ordered,
// the three totals as the server priced them, the status, and "Cancel order".
//
// The order comes from the TanStack cache: useOrderIntent put the 201 body there under GET
// /orders/{id}'s key, so this screen draws at once. After a restart the cache is empty and the
// same query fetches it. S4 adds the poll (paying, paid) to this same query.
import { orderQuery, type Order } from '@mensa/api';
import { cents, formatCents } from '@mensa/domain';
import { moneyLocaleFor, pickLanguage, useTranslation } from '@mensa/i18n';
import { orderStatus } from '@mensa/tokens';
import {
  Button,
  Chip,
  formatCountdown,
  StateMessage,
  StatusChip,
  useServerCountdown,
  useTheme,
} from '@mensa/ui';
import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { countdownLabel, PRICE_GROUPS, totalsLabel } from '@/a11y/labels';
import { api, serverClock } from '@/api';
import { TopBar } from '@/menu/TopBar';
import { OrderQr } from '@/order/OrderQr';
import { endOrder, forgetOrder } from '@/order/useOrderIntent';
import { useSession } from '@/session/useSession';

/**
 * How long the order in the cache counts as fresh: 5 s. Long enough that the 201 body seeded
 * by useOrderIntent is not fetched again the moment this screen mounts; short enough that a
 * return to this screen reads the order again. No polling yet: that is S4.
 */
const ORDER_STALE_MS = 5000;

export default function OrderScreen() {
  const { t } = useTranslation();
  const { colors, spacing, type } = useTheme();
  const router = useRouter();
  const session = useSession();
  const { id } = useLocalSearchParams<{ id: string }>();
  const query = useQuery({ ...orderQuery(api, id), staleTime: ORDER_STALE_MS });

  // Android's Back button does nothing here: the way out is "New order" / "Cancel order",
  // which also forget the order. A Back that left the order on disk and the flow `open` would
  // send the cashier to a menu that cannot ring up. (iOS: the swipe-back gesture is turned off
  // for this screen in app/_layout.tsx. Web: the menu offers "Show order", see app/index.tsx.)
  // Android only: react-native-web's BackHandler throws "not supported on web".
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => subscription.remove();
  }, []);

  if (session.status !== 'signedIn') return null;

  /** Forget this order on the till and go back to the menu. The server is not told. */
  function finish() {
    endOrder(id);
    // Back to the menu underneath. After a page reload on the web there is nothing underneath.
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }

  function body() {
    if (query.data !== undefined) return <OrderView order={query.data} onFinish={finish} />;
    if (query.isError) {
      return (
        <StateMessage
          icon="cloud-off"
          title={t('till.order.loadFailed')}
          hint={t('till.order.loadFailedHint')}
        >
          <View style={styles.retry}>
            <Button label={t('common.retry')} onPress={() => void query.refetch()} />
          </View>
        </StateMessage>
      );
    }
    return (
      <View style={[styles.center, { gap: spacing.lg }]}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={[type.bodyLarge, { color: colors.onSurfaceVariant }]}>
          {t('till.order.loading')}
        </Text>
      </View>
    );
  }

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.surface }]}>
      <TopBar
        title={query.data?.mensa.name ?? session.session.user.displayName}
        subtitle={query.data?.till.name ?? null}
        action={{ label: t('till.order.newOrder'), onPress: finish }}
      />
      {body()}
    </SafeAreaView>
  );
}

interface OrderViewProps {
  order: Order;
  onFinish: () => void;
}

/** The order with its QR code, while it can be paid, or the "expired" state once it cannot. */
function OrderView({ order, onFinish }: OrderViewProps) {
  const { t, i18n } = useTranslation();
  const { colors, spacing, type } = useTheme();
  const language = pickLanguage([i18n.language]);
  const locale = moneyLocaleFor(language);

  // Seconds left by SERVER time, re-read from the clock every second (shared with the student
  // app). An order fetched after a restart has the same expiresAt, so the countdown goes on
  // where it was instead of starting again at 5:00.
  const seconds = useServerCountdown(order.expiresAt, serverClock);
  // Expired by the server's own word (a read after expiry) or by its clock reaching expiresAt.
  // S4's poll will usually bring the `expired` status too; the clock is not late by a poll.
  const expired = order.status === 'expired' || seconds === 0;

  // Nothing can be paid any more: the intent leaves the disk, so a restart does not reopen
  // this order. The screen stays on "Expired" until the cashier taps New order.
  useEffect(() => {
    if (expired) forgetOrder(order.id);
  }, [expired, order.id]);

  const status = expired ? orderStatus.expired : orderStatus[order.status];
  // The server's totals (`amounts`, the cashier view of the order), not the basket's: the
  // server priced this order, and a menu changed since the till loaded it would make ours
  // wrong. cents() checks each one: a broken amount throws instead of showing a wrong total.
  const totals =
    order.amounts === undefined || order.amounts === null
      ? null
      : {
          student: cents(order.amounts.student),
          staff: cents(order.amounts.staff),
          guest: cents(order.amounts.guest),
        };

  return (
    <View style={styles.panes}>
      <ScrollView
        style={styles.left}
        contentContainerStyle={[styles.leftContent, { padding: spacing.lg, gap: spacing.md }]}
      >
        {expired ? (
          <StateMessage
            icon="timer-off"
            title={t('till.order.expired')}
            hint={t('till.order.expiredHint')}
          >
            <View style={styles.retry}>
              <Button label={t('till.order.newOrder')} onPress={onFinish} />
            </View>
          </StateMessage>
        ) : (
          <>
            <OrderQr payload={order.qrPayload} label={t('till.order.qrA11y', { id: order.id })} />
            <View style={[styles.code, { gap: spacing.xs }]}>
              <Text style={[type.labelLarge, { color: colors.onSurfaceVariant }]}>
                {t('till.order.codeLabel')}
              </Text>
              <Text
                // Selectable: on the web (and with a long press) the cashier can copy it.
                selectable
                style={[type.headlineSmall, styles.codeText, { color: colors.onSurface }]}
              >
                {order.id}
              </Text>
              <Text style={[type.bodyMedium, { color: colors.onSurfaceVariant }]}>
                {t('till.order.codeHint')}
              </Text>
            </View>
            {/* Not a live region: it changes every second, and a screen reader would read
                "4:59, 4:58, …" over everything else. Its label says the whole minutes.
                Wrapped to centre it: a Chip hugs its text at the start of its parent. */}
            <View style={styles.chip}>
              <Chip
                tone={seconds > 60 ? 'progress' : 'warning'}
                icon="timer"
                label={t('till.order.timeLeft', { time: formatCountdown(seconds) })}
                accessibilityLabel={countdownLabel(seconds, t)}
              />
            </View>
          </>
        )}
      </ScrollView>

      <View
        style={[
          styles.right,
          { backgroundColor: colors.surfaceContainer, borderLeftColor: colors.outlineVariant },
        ]}
      >
        <ScrollView contentContainerStyle={{ padding: spacing.lg, gap: spacing.md }}>
          <View style={[styles.heading, { gap: spacing.md }]}>
            <Text
              accessibilityRole="header"
              style={[type.titleLarge, styles.title, { color: colors.onSurface }]}
            >
              {t('till.order.title')}
            </Text>
            <StatusChip status={status} />
          </View>
          {order.items.map((line) => {
            const name = line.name[language];
            return (
              <Text
                key={line.itemId}
                // "2 times Coffee", not "2 multiplication sign Coffee".
                accessibilityLabel={t('till.order.lineA11y', { quantity: line.quantity, name })}
                style={[type.bodyLarge, { color: colors.onSurface }]}
              >
                {t('till.order.line', { quantity: line.quantity, name })}
              </Text>
            );
          })}
        </ScrollView>

        <View
          style={[
            styles.footer,
            { padding: spacing.lg, gap: spacing.md, borderTopColor: colors.outlineVariant },
          ]}
        >
          {totals !== null && (
            <View
              accessible
              accessibilityLabel={totalsLabel(totals, t, language)}
              style={{ gap: 4 }}
            >
              <Text style={[type.titleMedium, { color: colors.onSurface }]}>
                {t('till.totals.title')}
              </Text>
              {PRICE_GROUPS.map((group) => (
                <View key={group} style={styles.total}>
                  <Text style={[type.bodyLarge, { color: colors.onSurfaceVariant }]}>
                    {t(`priceGroup.${group}`)}
                  </Text>
                  <Text style={[type.titleMedium, styles.amount, { color: colors.onSurface }]}>
                    {formatCents(totals[group], locale)}
                  </Text>
                </View>
              ))}
            </View>
          )}
          {!expired && (
            <>
              <Button variant="outlined" label={t('till.order.cancel')} onPress={onFinish} />
              {/* Visible, not only an accessibility hint: every cashier should know that the
                  server is not told, and that the order simply expires. */}
              <Text style={[type.labelMedium, { color: colors.onSurfaceVariant }]}>
                {t('till.order.cancelHint')}
              </Text>
            </>
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  retry: { alignSelf: 'center', minWidth: 200 },
  // Half and half: the QR tile alone is about 500 dp wide (360 dp of code + the quiet zone).
  panes: { flex: 1, flexDirection: 'row' },
  left: { flex: 1 },
  leftContent: { flexGrow: 1, alignItems: 'center', justifyContent: 'center' },
  right: { flex: 1, borderLeftWidth: 1 },
  heading: { flexDirection: 'row', alignItems: 'center' },
  title: { flex: 1 },
  code: { alignItems: 'center' },
  // A row, centred: the Chip's own alignSelf only acts across a row (vertically), so
  // justifyContent can centre it.
  chip: { alignSelf: 'stretch', flexDirection: 'row', justifyContent: 'center' },
  codeText: { fontVariant: ['tabular-nums'], letterSpacing: 1 },
  footer: { borderTopWidth: 1 },
  total: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  amount: { fontVariant: ['tabular-nums'] },
});
