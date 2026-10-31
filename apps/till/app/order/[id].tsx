// "/order/<id>": the order the cashier just rung up, from the QR code to "Paid". Only reachable
// when signed in (the guard in app/_layout.tsx). Left: what the customer needs now (the QR
// code, the code and the time left; "Customer is paying…"; "Paid"; "Expired"). Right: what
// was ordered, the three totals as the server priced them, the status, and "Cancel order".
//
// The order comes from the TanStack cache: useOrderIntent put the 201 body there under GET
// /orders/{id}'s key, so this screen draws at once. From there the same query polls the
// order (2 s, then 5 s, see poll.ts) until it is paid or expired, and every read goes to the
// order flow as ORDER_READ: the reducer (intent.ts) decides what the screen shows.
import { orderQuery, paymentQuery, type Order, type PaymentDetail } from '@mensa/api';
import { cents, formatCents } from '@mensa/domain';
import { moneyLocaleFor, pickLanguage, useTranslation } from '@mensa/i18n';
import { orderStatus } from '@mensa/tokens';
import {
  Button,
  Chip,
  formatCountdown,
  StateMessage,
  StatusChip,
  useAnnounceOnIos,
  useServerCountdown,
  useTheme,
} from '@mensa/ui';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { queryOptions, useQueries, useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useEffectEvent } from 'react';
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
import { orderOnScreen, type OrderShown } from '@/order/intent';
import { OrderQr } from '@/order/OrderQr';
import { PaidPanel } from '@/order/PaidPanel';
import { keepNewest, orderPollMs, pollsSinceChange } from '@/order/poll';
import { endOrder, forgetOrder, orderFlow, useOrderFlow } from '@/order/useOrderIntent';
import { paymentPollMs, receiptFor } from '@/order/receipt';
import { useSession } from '@/session/useSession';

/**
 * How long the order in the cache counts as fresh: 5 s. Long enough that the 201 body seeded
 * by useOrderIntent is not fetched again the moment this screen mounts. The poll does not
 * depend on it (refetchInterval reads on its own clock); it only decides whether coming back
 * to the app (TanStack's focus refetch) reads the order at once.
 */
const ORDER_STALE_MS = 5000;

export default function OrderScreen() {
  const { t } = useTranslation();
  const { colors, spacing, type } = useTheme();
  const router = useRouter();
  const session = useSession();
  const { id } = useLocalSearchParams<{ id: string }>();
  const flow = useOrderFlow();

  const query = useQuery({
    ...orderQuery(api, id),
    staleTime: ORDER_STALE_MS,
    // The version guard of the cache: a lower version never replaces what is stored (and so
    // never reaches the screen). Equal and higher are taken.
    structuralSharing: keepNewest<Order>,
    // 2 s for the first reads after each change, then 5 s, with jitter; false once paid or
    // expired. Reads = answers + failures, so an outage also slows down to 5 s.
    // pollsSinceChange: the pace is fast again after every change of status.
    refetchInterval: (polled) => orderPollMs(polled.state.data?.status, pollsSinceChange(polled)),
    // Not gated on TanStack's focus flag (see useAppFocus in app/_layout.tsx): on 30 Oct
    // Android reported "background" for an overlay (the dev menu; on a device a permission
    // dialog or a system sheet) and never "active" again, which froze every poll of the
    // student's payment in flight. A till must never stop watching an order: the customer is
    // standing there. These polls run until the order is paid or expired, foreground or not.
    refetchIntervalInBackground: true,
  });

  // Every new read goes to the flow. Keyed on what can change (version, status) and on
  // whether the flow holds this order yet: after a restart RESUME comes from the layout,
  // and the read that arrived first is sent again once the flow is waiting for it.
  // useEffectEvent reads the newest data without making the object a dependency.
  const data = query.data;
  // What the screen shows: the flow's state when it holds this order, else the read's own.
  const shown = orderOnScreen(flow, id, data);
  const held = shown?.held ?? false;
  const readKey = data === undefined ? null : `${held}:${data.version}:${data.status}`;
  const sendRead = useEffectEvent(() => {
    if (query.data !== undefined) orderFlow.dispatch({ type: 'ORDER_READ', order: query.data });
  });
  useEffect(() => {
    if (readKey !== null) sendRead();
  }, [readKey]);

  // The payment of a paying or paid order (GET /payments/{paymentId}, which a cashier may read
  // for a payment at their till): its amount, price group and payer for the result. Read while
  // `paying` too, so the details are usually there the moment the order says paid. Polled only
  // while it says pending, then never again. useQueries with a list of zero or one: no payment
  // id, no query at all (and a new id after a declined try is simply another query).
  const paymentId =
    shown !== null && (shown.state.kind === 'paying' || shown.state.kind === 'paid')
      ? (shown.state.order.paymentId ?? null)
      : null;
  const [paymentRead] = useQueries({
    queries: (paymentId === null ? [] : [paymentId]).map((pid) =>
      // queryOptions() only adds types: inside a .map(), TanStack cannot infer what
      // refetchInterval's `polled` holds without it.
      queryOptions({
        ...paymentQuery(api, pid),
        // The same version guard as the order: a lower version never replaces what is stored.
        structuralSharing: keepNewest<PaymentDetail>,
        refetchInterval: (polled) =>
          paymentPollMs(polled.state.data?.status, pollsSinceChange(polled)),
        // Same reason as the order poll above.
        refetchIntervalInBackground: true,
      }),
    ),
  });
  const payment = paymentRead?.data;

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
    if (shown !== null) {
      return (
        <OrderView shown={shown.state} held={shown.held} payment={payment} onFinish={finish} />
      );
    }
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
        title={data?.mensa.name ?? session.session.user.displayName}
        subtitle={data?.till.name ?? null}
        action={{ label: t('till.order.newOrder'), onPress: finish }}
      />
      {body()}
    </SafeAreaView>
  );
}

interface OrderViewProps {
  /** What the screen shows (see orderOnScreen). */
  shown: OrderShown;
  /** The flow holds this order: its countdown may dispatch TIMED_OUT. */
  held: boolean;
  /** The newest read of the order's payment, once there is one. */
  payment: PaymentDetail | undefined;
  onFinish: () => void;
}

/** The order in its current state: QR code, "paying", "paid" or "expired", and the lines. */
function OrderView({ shown, held, payment, onFinish }: OrderViewProps) {
  const { t, i18n } = useTranslation();
  const { colors, spacing, type } = useTheme();
  const language = pickLanguage([i18n.language]);
  const locale = moneyLocaleFor(language);
  const { order } = shown;

  // Seconds left by SERVER time, re-read from the clock every second (shared with the student
  // app). An order fetched after a restart has the same expiresAt, so the countdown goes on
  // where it was instead of starting again at 5:00.
  const seconds = useServerCountdown(order.expiresAt, serverClock);
  const timeUp = seconds === 0;
  // At 0 the reducer moves `open` to `expired` at once, instead of waiting up to a poll for
  // the server to say so. Only `open`: a pending payment holds the order (the reducer ignores
  // TIMED_OUT in `paying` anyway). Not held (a URL typed into the browser): the flow is not
  // showing this order, so the screen decides from the clock below without the reducer.
  useEffect(() => {
    if (held && timeUp && shown.kind === 'open') {
      orderFlow.dispatch({ type: 'TIMED_OUT', orderId: order.id });
    }
  }, [held, timeUp, shown.kind, order.id]);
  const kind = !held && timeUp && shown.kind === 'open' ? 'expired' : shown.kind;

  // Nothing can be paid any more: the intent leaves the disk, so a restart does not reopen
  // this order. The screen stays on "Expired" until the cashier taps New order. A paid order
  // keeps its intent until "New order": a restart shows the result again.
  useEffect(() => {
    if (kind === 'expired') forgetOrder(order.id);
  }, [kind, order.id]);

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

  function left() {
    switch (kind) {
      case 'expired':
        return (
          <StateMessage
            icon="timer-off"
            title={t('till.order.expired')}
            hint={t('till.order.expiredHint')}
          >
            <View style={styles.retry}>
              <Button label={t('till.order.newOrder')} onPress={onFinish} />
            </View>
          </StateMessage>
        );
      case 'paying':
        return <PayingPanel />;
      case 'paid':
        return <PaidPanel receipt={receiptFor(order, payment)} onNext={onFinish} />;
      case 'open':
        return (
          <>
            {shown.kind === 'open' && shown.declinedOnce === true && <DeclinedNotice />}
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
        );
    }
  }

  return (
    <View style={styles.panes}>
      <ScrollView
        style={styles.left}
        contentContainerStyle={[styles.leftContent, { padding: spacing.lg, gap: spacing.md }]}
      >
        {left()}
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
            <StatusChip status={orderStatus[kind]} />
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
          {/* Only while the order is open: while paying, somebody's money is on the way (the
              top bar's "New order" stays as the way out of a payment that hangs for minutes);
              paid and expired have their own "New order" on the left. */}
          {kind === 'open' && (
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

/**
 * Above the QR code after a declined payment: the order is free again and the customer can
 * pay once more (with another card, after topping up). Icon + words + colour, like a status.
 * A polite live region on Android and an announcement on iOS, once, when it appears.
 */
function DeclinedNotice() {
  const { t } = useTranslation();
  const { colors, spacing, type } = useTheme();
  const text = t('till.order.declined');
  useAnnounceOnIos(text);
  return (
    <View
      accessibilityLiveRegion="polite"
      style={[
        styles.notice,
        { backgroundColor: colors.errorContainer, padding: spacing.md, gap: spacing.sm },
      ]}
    >
      <MaterialIcons
        name="cancel"
        size={24}
        color={colors.onErrorContainer}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      />
      <Text style={[type.bodyLarge, styles.noticeText, { color: colors.onErrorContainer }]}>
        {text}
      </Text>
    </View>
  );
}

/**
 * While a payment is being checked. The QR code is gone on purpose: a second customer must not
 * scan an order someone is already paying. No countdown either: a pending payment holds the
 * order, so it cannot run out while this shows. A spinner without a percentage, because the
 * server gives no progress; usually a few seconds, sometimes minutes.
 */
function PayingPanel() {
  const { t } = useTranslation();
  const { colors, spacing, type } = useTheme();
  const title = t('till.order.paying');
  const hint = t('till.order.payingHint');
  useAnnounceOnIos(title);
  return (
    <View style={[styles.panel, { gap: spacing.lg }]}>
      <ActivityIndicator size="large" color={colors.primary} />
      {/* One element, a polite live region: TalkBack reads it once when it appears. */}
      <View accessible accessibilityLiveRegion="polite" style={[styles.panel, { gap: spacing.sm }]}>
        <Text
          accessibilityRole="header"
          style={[type.headlineSmall, styles.centered, { color: colors.onSurface }]}
        >
          {title}
        </Text>
        <Text style={[type.bodyLarge, styles.centered, { color: colors.onSurfaceVariant }]}>
          {hint}
        </Text>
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
  notice: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', borderRadius: 12 },
  noticeText: { flex: 1 },
  panel: { alignItems: 'center', maxWidth: 480 },
  centered: { textAlign: 'center' },
});
