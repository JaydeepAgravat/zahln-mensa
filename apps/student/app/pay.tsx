// "/pay?order=<id>": where the scanner, the typed code and the deep link zahln://pay?order=<id>
// all land. Only reachable when signed in (the guard in app/_layout.tsx).
//
// ONE route for the whole pay flow, driven by the pay reducer (@mensa/domain) through
// usePayIntent. This screen does no thinking of its own: toScreenState turns the reducer
// state, the order query and the config gate into one `screen.kind`, and each kind has one
// small view below. F5 shows the order and the price; F6 adds the biometric prompt and the
// payment itself.
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { configQuery, type Order } from '@mensa/api';
import { formatCents, type OrderRead } from '@mensa/domain';
import { moneyLocaleFor, pickLanguage, useTranslation } from '@mensa/i18n';
import { orderStatus } from '@mensa/tokens';
import { useQuery } from '@tanstack/react-query';
import { Redirect, Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, type ComponentProps, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api } from '@/api';
import { Button } from '@/components/Button';
import { Chip, StatusChip, type KnownStatus } from '@/components/StatusChip';
import { config } from '@/config';
import { configGate } from '@/pay/configGate';
import { canStartPaying, countdownPhase, formatCountdown } from '@/pay/countdown';
import { toScreenState, type PayButton } from '@/pay/screenState';
import { usePayIntent } from '@/pay/usePayIntent';
import { useServerCountdown } from '@/pay/useServerCountdown';
import { parseOrderCode } from '@/scan/orderCode';
import { useTheme } from '@/theme';

export default function Pay() {
  const { t } = useTranslation();
  // The `order` query parameter. A deep link can carry anything, so it is checked with the same
  // rule as a scanned code before it is sent to the server.
  const { order } = useLocalSearchParams<{ order?: string }>();
  const orderId = parseOrderCode(order ?? '');

  return (
    <SafeAreaView edges={['bottom']} style={styles.screen}>
      <Stack.Screen options={{ title: t('pay.title') }} />
      {orderId === null ? (
        <Message icon="link-off" title={t('pay.invalid')}>
          <ScanAgainButton variant="filled" />
        </Message>
      ) : (
        // key: a deep link to another order while this screen is open gives a fresh flow
        // (new reducer, new query), never the old order's state with the new id.
        <PayFlow key={orderId} orderId={orderId} />
      )}
    </SafeAreaView>
  );
}

/** The flow for one order: one view per screen state. */
function PayFlow({ orderId }: { orderId: string }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const pay = usePayIntent(orderId);
  // GET /config: the kill switch and the minimum app version. staleTime 60 s: within a minute
  // the cached answer is used as it is (scanning three orders in a row asks once); after
  // that the next pay screen reads it again. A config change reaches us within a minute,
  // and the server checks both switches on the payment anyway.
  const appConfig = useQuery({ ...configQuery(api), staleTime: 60_000 });
  const screen = toScreenState(
    pay.state,
    { read: pay.read, error: pay.error },
    { gate: configGate(appConfig.data, config.appVersion), failed: appConfig.isError },
  );

  switch (screen.kind) {
    case 'loading':
      return (
        <Message title={t('pay.loading')}>
          <ActivityIndicator size="large" color={colors.primary} />
        </Message>
      );
    case 'notFound':
      return (
        <Message icon="search-off" title={t('pay.notFound')} hint={t('pay.notFoundHint')}>
          <ScanAgainButton variant="filled" />
        </Message>
      );
    case 'loadFailed':
      return (
        <Message icon="cloud-off" title={t('pay.loadFailed')} hint={t('pay.loadFailedHint')}>
          <Button
            label={t('common.retry')}
            disabled={pay.isFetching}
            onPress={() => void pay.refetch()}
          />
          <ScanAgainButton variant="outlined" />
        </Message>
      );
    case 'cannotPay':
      return (
        <Message icon="block" title={t('pay.cannotPay')} hint={t('pay.cannotPayHint')}>
          <ScanAgainButton variant="outlined" />
        </Message>
      );
    case 'updateRequired':
      // replace (what Redirect does): Back from the update screen goes home, not here.
      return <Redirect href="/update-required" />;
    case 'review':
      // The raw order is there whenever the reducer has a read (the read came from it);
      // the check is for TypeScript.
      return pay.order === undefined ? null : (
        <Review
          order={pay.order}
          read={screen.order}
          payTapped={screen.payTapped}
          payButton={screen.payButton}
          onPay={() => pay.dispatch({ type: 'PAY_TAPPED' })}
          onTimeUp={() => void pay.refetch()}
        />
      );
    case 'orderBusy':
      // usePayIntent polls the order every 2 s here; the reducer leaves this state by itself.
      return (
        <Message status={orderStatus.paying} title={t('pay.busy')} hint={t('pay.busyHint')}>
          <ActivityIndicator size="large" color={colors.primary} />
        </Message>
      );
    case 'expired':
      return (
        <Message status={orderStatus.expired} title={t('pay.expired')} hint={t('pay.expiredHint')}>
          <ScanAgainButton variant="filled" />
        </Message>
      );
    case 'alreadyPaid':
      // No green "Paid" chip on purpose: green means "your payment went through" (PLAN 4.1),
      // and this may be someone else's payment. A neutral icon and words instead.
      return (
        <Message icon="info-outline" title={t('pay.alreadyPaid')} hint={t('pay.alreadyPaidHint')}>
          <ScanAgainButton variant="outlined" />
        </Message>
      );
    case 'failed':
      return (
        <Message icon="error-outline" title={t('pay.failed', { code: screen.code })}>
          <ScanAgainButton variant="outlined" />
        </Message>
      );
    case 'notWiredYet':
      return <Message title={t('pay.notWired')} />;
  }
}

interface ReviewProps {
  /** The raw order: mensa, till, items and price group (the reducer does not keep these). */
  order: Order;
  /** The reducer's newest read: the amount that will be paid, and expiresAt. */
  read: OrderRead;
  payTapped: boolean;
  /** From the config gate: ready, waiting for GET /config, or payments paused. */
  payButton: PayButton;
  onPay: () => void;
  /** Called once when the countdown reaches 0. */
  onTimeUp: () => void;
}

/** What the student checks before paying: where, what, how much, how long. */
function Review({ order, read, payTapped, payButton, onPay, onTimeUp }: ReviewProps) {
  const { t, i18n } = useTranslation();
  const { colors, spacing, type } = useTheme();
  // i18n.language is a plain string to TypeScript; pickLanguage turns it into 'de' | 'en'.
  const language = pickLanguage([i18n.language]);
  const amount = formatCents(read.amountCents, moneyLocaleFor(language));

  const seconds = useServerCountdown(read.expiresAt);
  const phase = countdownPhase(seconds);

  // At 0 the server has (by its own clock) expired the order. Read it once more, so the
  // `expired` status arrives and the reducer leaves review (it does on a non-open read).
  // Once only: the ref remembers it, so a re-render at 0 does not fetch again.
  const timeUpHandled = useRef(false);
  useEffect(() => {
    if (phase === 'over' && !timeUpHandled.current) {
      timeUpHandled.current = true;
      onTimeUp();
    }
  }, [phase, onTimeUp]);

  // Spoken only when the phase changes (60 s, 9 s, 0), never every second: a screen reader
  // reading "4:58, 4:57 …" would never stop talking and the student could not use anything
  // else on the screen. Android reads the live region below by itself when its text changes;
  // iOS has no live regions, so there we announce it explicitly.
  const phaseMessage = phase === 'running' ? '' : t(`pay.phase.${phase}`);
  useEffect(() => {
    if (Platform.OS === 'ios' && phaseMessage !== '') {
      AccessibilityInfo.announceForAccessibility(phaseMessage);
    }
  }, [phaseMessage]);

  const groupName = order.priceGroup ? t(`role.${order.priceGroup}`) : '';
  const time = formatCountdown(seconds);

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={{ padding: spacing.lg, gap: spacing.xl }}>
        <View style={{ gap: spacing.sm }}>
          <Text accessibilityRole="header" style={[type.titleLarge, { color: colors.onSurface }]}>
            {t('pay.place', { mensa: order.mensa.name, till: order.till.name })}
          </Text>
          {phase === 'over' ? (
            <StatusChip status={orderStatus.expired} />
          ) : (
            <Chip
              // Blue while there is time, amber in the last minute, red when it is too late.
              tone={phase === 'running' ? 'progress' : phase === 'lastMinute' ? 'warning' : 'error'}
              icon="timer"
              label={t('pay.timeLeft', { time })}
              accessibilityLabel={t('pay.timeLeftA11y', { time })}
            />
          )}
        </View>

        <View style={{ gap: spacing.sm }}>
          <Text style={[type.titleMedium, { color: colors.onSurfaceVariant }]}>
            {t('pay.items')}
          </Text>
          {order.items.map((item) => (
            <Text key={item.itemId} style={[type.bodyLarge, { color: colors.onSurface }]}>
              {t('pay.item', { quantity: item.quantity, name: item.name[language] })}
            </Text>
          ))}
        </View>

        <View style={[styles.divider, { backgroundColor: colors.outlineVariant }]} />

        <View style={{ gap: spacing.xs }}>
          <Text style={[type.titleMedium, { color: colors.onSurfaceVariant }]}>
            {t('pay.yourPrice', { group: groupName })}
          </Text>
          <Text style={[type.displaySmall, { color: colors.onSurface }]}>{amount}</Text>
        </View>

        <Text
          accessibilityLiveRegion="polite"
          style={[type.bodyLarge, { color: phase === 'running' ? colors.onSurface : colors.error }]}
        >
          {phaseMessage}
        </Text>
        {payTapped && (
          <Text style={[type.bodyMedium, { color: colors.onSurfaceVariant }]}>
            {t('pay.notWired')}
          </Text>
        )}
      </ScrollView>

      {/* Outside the scroll view, so Pay is always visible however long the order is. */}
      <View style={{ padding: spacing.lg, gap: spacing.md }}>
        {!canStartPaying(phase) ? (
          <ScanAgainButton variant="filled" />
        ) : payButton === 'paused' ? (
          <PausedCard />
        ) : (
          // PAY_TAPPED moves the reducer to `authenticating`; F6 opens the biometric prompt
          // there. Disabled after the tap (a double tap does nothing twice) and for the moment
          // GET /config takes (we do not yet know whether paying is allowed).
          <Button
            label={t('pay.pay', { amount })}
            disabled={payTapped || payButton === 'waitingForConfig'}
            onPress={onPay}
          />
        )}
      </View>
    </View>
  );
}

/** Takes the Pay button's place while ZAHLN has switched payments off. */
function PausedCard() {
  const { t } = useTranslation();
  const { colors, spacing, type } = useTheme();
  return (
    <View
      // Read as one block ("Payments are paused right now. Nothing was charged …").
      accessible
      style={[styles.card, { backgroundColor: colors.errorContainer, padding: spacing.lg }]}
    >
      <View style={[styles.row, { gap: spacing.sm }]}>
        <MaterialIcons name="pause-circle-outline" size={24} color={colors.onErrorContainer} />
        <Text style={[type.titleMedium, { color: colors.onErrorContainer, flexShrink: 1 }]}>
          {t('pay.paused')}
        </Text>
      </View>
      <Text style={[type.bodyMedium, { color: colors.onErrorContainer }]}>
        {t('pay.pausedHint')}
      </Text>
    </View>
  );
}

type IconName = ComponentProps<typeof MaterialIcons>['name'];

interface MessageProps {
  title: string;
  hint?: string;
  /** A status chip from @mensa/tokens above the title … */
  status?: KnownStatus;
  /** … or a plain icon. */
  icon?: IconName;
  /** Buttons or a spinner below the text. */
  children?: ReactNode;
}

/** A centred message: chip or icon, title, hint, actions. Every non-review state uses it. */
function Message({ title, hint, status, icon, children }: MessageProps) {
  const { colors, spacing, type } = useTheme();
  return (
    <View style={[styles.message, { padding: spacing.lg, gap: spacing.lg }]}>
      {status !== undefined && <StatusChip status={status} />}
      {icon !== undefined && (
        // Decorative: the title says the same in words, so screen readers skip it.
        <MaterialIcons
          name={icon}
          size={48}
          color={colors.onSurfaceVariant}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        />
      )}
      <Text accessibilityRole="header" style={[type.titleLarge, { color: colors.onSurface }]}>
        {title}
      </Text>
      {hint !== undefined && (
        <Text style={[type.bodyLarge, { color: colors.onSurfaceVariant }]}>{hint}</Text>
      )}
      {children}
    </View>
  );
}

/** Back to the scanner. replace: the pay screen leaves the history, so Back from scan goes home. */
function ScanAgainButton({ variant }: { variant: 'filled' | 'outlined' }) {
  const { t } = useTranslation();
  const router = useRouter();
  return (
    <Button variant={variant} label={t('pay.scanAgain')} onPress={() => router.replace('/scan')} />
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  message: { flex: 1, justifyContent: 'center' },
  divider: { height: StyleSheet.hairlineWidth },
  card: { borderRadius: 12, gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center' },
});
