// "/pay?order=<id>": where the scanner, the typed code and the deep link zahln://pay?order=<id>
// all land. Only reachable when signed in (the guard in app/_layout.tsx).
//
// ONE route for the whole pay flow, driven by the pay reducer (@mensa/domain) through
// usePayIntent. This screen does no thinking of its own: toScreenState turns the reducer
// state, the order query and the config gate into one `screen.kind`, and each kind has one
// small view below: the review, sending, checking, and the results.
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { configQuery, type Order } from '@mensa/api';
import {
  formatCents,
  MAX_SUBMIT_ATTEMPTS,
  type Cents,
  type CheckingState,
  type OrderRead,
} from '@mensa/domain';
import { moneyLocaleFor, pickLanguage, useTranslation } from '@mensa/i18n';
import { orderStatus, paymentStatus } from '@mensa/tokens';
import {
  Button,
  Chip,
  formatCountdown,
  spokenText,
  StatusChip,
  useAnnounceOnIos,
  useFocusOnChange,
  useServerCountdown,
  useServerNow,
  useTheme,
  type KnownStatus,
} from '@mensa/ui';
import { useQuery } from '@tanstack/react-query';
import { Redirect, Stack, useLocalSearchParams, usePreventRemove, useRouter } from 'expo-router';
import {
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type ComponentRef,
  type ReactNode,
} from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  countdownAccessibilityLabel,
  itemAccessibilityLabel,
  priceAccessibilityLabel,
} from '@/a11y/labels';
import { api, serverClock } from '@/api';
import { config } from '@/config';
import { configGate } from '@/pay/configGate';
import { canStartPaying, countdownPhase } from '@/pay/countdown';
import { checkingView, toScreenState, type PayButton } from '@/pay/screenState';
import { usePayIntent } from '@/pay/usePayIntent';
import { usePayMarks } from '@/perf/usePayMarks';
import { parseOrderCode } from '@/scan/orderCode';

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
        <Message icon="link-off" title={t('pay.invalid')} focusTitle>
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
  const amountText = useAmountText();
  // Perf: pay:review (first review of this order) and pay:result (first result after a confirm).
  usePayMarks(orderId, screen.kind);

  // While the payment is out, Back (header arrow, Android back button, iOS swipe) must not
  // drop the flow silently. We ask first. Leaving is allowed: the intent stays on disk, so the
  // next start (or the next open of this order) picks the payment up again.
  // `leaving`: the student chose to go; the guard must be off before the screen is removed.
  const [leaving, setLeaving] = useState(false);
  const paymentOut = screen.kind === 'sending' || screen.kind === 'checking';
  const router = useRouter();
  const allowLeave = usePreventRemove(paymentOut && !leaving, ({ repeat }) => {
    Alert.alert(t('pay.leave.title'), t('pay.leave.body'), [
      { text: t('pay.leave.stay'), style: 'cancel' },
      {
        text: t('pay.leave.leave'),
        style: 'destructive',
        onPress: () => {
          setLeaving(true);
          // Runs the navigation that was stopped (Back, swipe) now that we may leave.
          repeat();
        },
      },
    ]);
  });

  switch (screen.kind) {
    case 'loading':
      return (
        <Message title={t('pay.loading')}>
          <ActivityIndicator size="large" color={colors.primary} />
        </Message>
      );
    case 'notFound':
      return (
        <Message
          icon="search-off"
          title={t('pay.notFound')}
          hint={t('pay.notFoundHint')}
          focusTitle
        >
          <ScanAgainButton variant="filled" />
        </Message>
      );
    case 'loadFailed':
      return (
        <Message
          icon="cloud-off"
          title={t('pay.loadFailed')}
          hint={t('pay.loadFailedHint')}
          focusTitle
        >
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
        <Message icon="block" title={t('pay.cannotPay')} hint={t('pay.cannotPayHint')} focusTitle>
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
          needsInAppConfirm={pay.needsInAppConfirm}
          onPay={() => pay.dispatch({ type: 'PAY_TAPPED' })}
          onConfirmInApp={pay.confirmInApp}
          onCancelConfirm={pay.cancelConfirm}
          onTimeUp={() => void pay.refetch()}
        />
      );
    case 'orderBusy':
      // usePayIntent polls the order every 2 s here; the reducer leaves this state by itself.
      return (
        <Message
          status={orderStatus.paying}
          title={t('pay.busy')}
          hint={t('pay.busyHint')}
          focusTitle
        >
          <ActivityIndicator size="large" color={colors.primary} />
        </Message>
      );
    case 'expired':
      return (
        <Message
          status={orderStatus.expired}
          title={t('pay.expired')}
          hint={t('pay.expiredHint')}
          focusTitle
        >
          <ScanAgainButton variant="filled" />
        </Message>
      );
    case 'alreadyPaid':
      // No green "Paid" chip on purpose: green means "your payment went through" (PLAN 4.1),
      // and this may be someone else's payment. A neutral icon and words instead.
      return (
        <Message
          icon="info-outline"
          title={t('pay.alreadyPaid')}
          hint={t('pay.alreadyPaidHint')}
          focusTitle
        >
          <ScanAgainButton variant="outlined" />
        </Message>
      );
    case 'sending':
      // The attempt number only from the second try: "Sending … (1/5)" would worry for nothing.
      // `live`: "Sending" and each new attempt are spoken once; screen readers read "(2/5)" as
      // "2 slash 5", so they get "attempt 2 of 5" instead.
      return (
        <Message
          title={t('pay.sending')}
          live
          {...(screen.attempt > 1 && {
            hint: t('pay.retrying', { attempt: screen.attempt, max: MAX_SUBMIT_ATTEMPTS }),
            hintAccessibilityLabel: t('pay.retryingA11y', {
              attempt: screen.attempt,
              max: MAX_SUBMIT_ATTEMPTS,
            }),
          })}
        >
          <ActivityIndicator size="large" color={colors.primary} />
        </Message>
      );
    case 'checking':
      return (
        <Checking
          checking={screen.checking}
          amount={amountText(screen.amountCents)}
          onContinueInHistory={() => {
            // replace: Back from History goes home, not into this pay screen. The intent stays
            // on disk and the payment keeps its pending state on the server: History shows it
            // (row and banner, which leads back here), as does the next app start.
            setLeaving(true);
            allowLeave();
            router.replace('/history');
          }}
        />
      );
    case 'paid':
      return (
        <Message
          status={paymentStatus.confirmed}
          title={t('pay.paid')}
          hint={t('pay.paidHint', { amount: amountText(screen.amountCents) })}
          focusTitle
        >
          <HomeButton />
        </Message>
      );
    case 'declined':
      return (
        <Message
          status={paymentStatus.declined}
          title={t('pay.declined')}
          hint={t('pay.declinedHint')}
          focusTitle
        >
          <ScanAgainButton variant="filled" />
        </Message>
      );
    case 'paused':
      return (
        <Message
          icon="pause-circle-outline"
          title={t('pay.paused')}
          hint={t('pay.pausedHint')}
          focusTitle
        >
          <ScanAgainButton variant="outlined" />
        </Message>
      );
    case 'bug':
      return (
        <Message
          icon="bug-report"
          title={t('pay.bug', { code: screen.code })}
          hint={t('pay.bugHint')}
          focusTitle
        >
          <ScanAgainButton variant="filled" />
        </Message>
      );
    case 'failed':
      return (
        <Message icon="error-outline" title={t('pay.failed', { code: screen.code })} focusTitle>
          <ScanAgainButton variant="outlined" />
        </Message>
      );
    case 'leaving':
      // usePayIntent signs out or opens the update screen; this shows for one frame at most.
      return null;
  }
}

interface CheckingProps {
  checking: CheckingState;
  amount: string;
  onContinueInHistory: () => void;
}

/**
 * The outcome is not known yet (PLAN 4.1 "Checking phases"). Yellow "Pending", never green or
 * red, in all three phases; only what we say changes with time:
 * - 0–10 s: "Checking your payment…" (the server usually decides in a few seconds);
 * - 10–45 s: "Taking longer than usual" + a hint;
 * - from 45 s: "Still being checked" + "Continue in History" / "Keep waiting".
 * Polling never stops in any phase (usePayIntent); these words only keep the student from
 * staring at a spinner without knowing whether to stay. Screen readers hear each phase once
 * (Message's `live`), never the once-a-second re-render.
 */
function Checking({ checking, amount, onContinueInHistory }: CheckingProps) {
  const { t } = useTranslation();
  const { colors, spacing } = useTheme();
  const nowMs = useServerNow(serverClock);
  const [keptWaitingAt, setKeptWaitingAt] = useState<number | null>(null);
  const { phase, offerChoice } = checkingView(checking, nowMs, keptWaitingAt);
  const hint = phase === 'checking' ? t('pay.checkingAmount', { amount }) : t('checking.hint');

  return (
    <Message status={paymentStatus.pending} title={t(`status.checking.${phase}`)} hint={hint} live>
      {offerChoice ? (
        <View style={{ gap: spacing.md }}>
          <Button label={t('checking.continueInHistory')} onPress={onContinueInHistory} />
          <Button
            variant="outlined"
            label={t('checking.keepWaiting')}
            onPress={() => setKeptWaitingAt(nowMs)}
          />
        </View>
      ) : (
        <ActivityIndicator size="large" color={colors.primary} />
      )}
    </Message>
  );
}

/** Cents as text in the app's language, e.g. "8,20 €" / "€8.20". */
function useAmountText(): (amount: Cents) => string {
  const { i18n } = useTranslation();
  const locale = moneyLocaleFor(pickLanguage([i18n.language]));
  return (amount) => formatCents(amount, locale);
}

interface ReviewProps {
  /** The raw order: mensa, till, items and price group (the reducer does not keep these). */
  order: Order;
  /** The reducer's newest read: the amount that will be paid, and expiresAt. */
  read: OrderRead;
  payTapped: boolean;
  /** From the config gate: ready, waiting for GET /config, or payments paused. */
  payButton: PayButton;
  /** The phone has no screen lock: show our own confirm button instead of the system prompt. */
  needsInAppConfirm: boolean;
  onPay: () => void;
  onConfirmInApp: () => void;
  onCancelConfirm: () => void;
  /** Called once when the countdown reaches 0. */
  onTimeUp: () => void;
}

/** What the student checks before paying: where, what, how much, how long. */
function Review({
  order,
  read,
  payTapped,
  payButton,
  needsInAppConfirm,
  onPay,
  onConfirmInApp,
  onCancelConfirm,
  onTimeUp,
}: ReviewProps) {
  const { t, i18n } = useTranslation();
  const { colors, spacing, type } = useTheme();
  // i18n.language is a plain string to TypeScript; pickLanguage turns it into 'de' | 'en'.
  const language = pickLanguage([i18n.language]);
  const amount = formatCents(read.amountCents, moneyLocaleFor(language));

  const seconds = useServerCountdown(read.expiresAt, serverClock);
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
  // else on the screen. So the countdown chip is NOT a live region; this line is. Android reads
  // the live region below by itself when its text changes; on iOS the hook announces it.
  const phaseMessage = phase === 'running' ? '' : t(`pay.phase.${phase}`);
  useAnnounceOnIos(phaseMessage);

  // The screen reader starts on the place heading when the review appears. Without this,
  // TalkBack puts its focus on the first focusable element of the new screen, which is the
  // header's back button ("Navigate up"): the scanner REPLACED itself with this screen, so to
  // Android it is a new window. Keyed by the order id: once per order, never on the countdown's
  // re-renders every second.
  const headingRef = useRef<ComponentRef<typeof Text>>(null);
  useFocusOnChange(headingRef, order.id);

  const groupName = order.priceGroup ? t(`role.${order.priceGroup}`) : '';
  const time = formatCountdown(seconds);

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={{ padding: spacing.lg, gap: spacing.xl }}>
        <View style={{ gap: spacing.sm }}>
          <Text
            ref={headingRef}
            accessibilityRole="header"
            style={[type.titleLarge, { color: colors.onSurface }]}
          >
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
              accessibilityLabel={countdownAccessibilityLabel(seconds, t)}
            />
          )}
        </View>

        <View style={{ gap: spacing.sm }}>
          <Text style={[type.titleMedium, { color: colors.onSurfaceVariant }]}>
            {t('pay.items')}
          </Text>
          {order.items.map((item) => (
            <Text
              key={item.itemId}
              // "2 times Vegetarian dish of the day", not "2 multiplication sign …".
              accessibilityLabel={itemAccessibilityLabel(item.quantity, item.name[language], t)}
              style={[type.bodyLarge, { color: colors.onSurface }]}
            >
              {t('pay.item', { quantity: item.quantity, name: item.name[language] })}
            </Text>
          ))}
        </View>

        <View style={[styles.divider, { backgroundColor: colors.outlineVariant }]} />

        <View
          // One stop: "Your price, Student, €8.20" instead of a caption and a bare number.
          accessible
          accessibilityLabel={priceAccessibilityLabel(amount, groupName, t)}
          style={{ gap: spacing.xs }}
        >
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
      </ScrollView>

      {/* Outside the scroll view, so Pay is always visible however long the order is. */}
      <View style={{ padding: spacing.lg, gap: spacing.md }}>
        {!canStartPaying(phase) ? (
          <ScanAgainButton variant="filled" />
        ) : payButton === 'paused' ? (
          <PausedCard />
        ) : payTapped && needsInAppConfirm ? (
          <InAppConfirm amount={amount} onConfirm={onConfirmInApp} onCancel={onCancelConfirm} />
        ) : (
          // PAY_TAPPED moves the reducer to `authenticating`, where usePayIntent opens the
          // device prompt. Disabled after the tap (a double tap does nothing twice) and for the
          // moment GET /config takes (we do not yet know whether paying is allowed).
          // The hint only when the system prompt will appear (not for our own confirm button).
          // busy after the tap: the reader says so while the prompt is opening.
          <Button
            label={t('pay.pay', { amount })}
            disabled={payTapped || payButton === 'waitingForConfig'}
            busy={payTapped}
            {...(!needsInAppConfirm && { hint: t('pay.payHint') })}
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

interface InAppConfirmProps {
  amount: string;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * The fallback when the phone has no screen lock at all (PLAN risk table): the system prompt
 * cannot appear, so the student confirms with an explicit button, and the notice says why.
 * Without any lock, anyone holding the phone could do the same; the notice says that too.
 */
function InAppConfirm({ amount, onConfirm, onCancel }: InAppConfirmProps) {
  const { t } = useTranslation();
  const { colors, spacing, type } = useTheme();
  const title = t('pay.confirm.noLockTitle');
  const hint = t('pay.confirm.noLockHint');
  return (
    <View style={{ gap: spacing.md }}>
      <View
        // ONE element, read as one sentence: "No screen lock set up: confirm here. This phone
        // has …". A plain group, no "alert" role: it explains, it does not warn of an error, and
        // TalkBack would add the word "Alert". The polite live region already reads it when it
        // appears after the Pay tap. Our own label, so the icon cannot add an empty part.
        accessible
        accessibilityLabel={spokenText([title, hint])}
        accessibilityLiveRegion="polite"
        style={[styles.card, { backgroundColor: colors.warningContainer, padding: spacing.lg }]}
      >
        <View style={[styles.row, { gap: spacing.sm }]}>
          {/* Decorative: the title says it in words. Left visible to TalkBack, the icon font's
              glyph was an element with an empty name, read as a leading ". ". */}
          <MaterialIcons
            name="lock-open"
            size={24}
            color={colors.onWarningContainer}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          />
          <Text style={[type.titleMedium, { color: colors.onWarningContainer, flexShrink: 1 }]}>
            {title}
          </Text>
        </View>
        <Text style={[type.bodyMedium, { color: colors.onWarningContainer }]}>{hint}</Text>
      </View>
      <Button label={`${t('pay.confirm.button')} · ${amount}`} onPress={onConfirm} />
      <Button variant="outlined" label={t('common.cancel')} onPress={onCancel} />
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
  /** What a screen reader says for the hint, when the visible text reads badly ("2/5"). */
  hintAccessibilityLabel?: string;
  /**
   * Moves the screen reader to the title (with its hint) when the message appears or its title
   * changes: the results. A blind student then hears "Paid, €8.20 …" at once instead of
   * searching the screen for it.
   */
  focusTitle?: boolean;
  /**
   * A progress message (sending, checking): title and hint are spoken once whenever they
   * change, without moving the focus. Android: a polite live region; iOS: an announcement.
   */
  live?: boolean;
}

/**
 * A centred message: chip or icon, title, hint, actions. Every non-review state uses it.
 *
 * key: a progress message (`live`) and a result (`focusTitle`) are never the same element.
 * React keeps a component when the next screen renders the same one in the same place, and
 * only changes its props: "Sending" → "Paid" (the POST answered `confirmed` at once) would turn
 * the mounted polite live region into the focused heading, and TalkBack read the result twice,
 * once for the text change and once for the focus. A new key mounts the result fresh, without
 * a live region from its first render. Sending attempt 2 → 3 keeps the key, so the live region
 * still reads that change.
 */
function Message(props: MessageProps) {
  return <MessageView key={props.live === true ? 'live' : 'still'} {...props} />;
}

function MessageView({
  title,
  hint,
  status,
  icon,
  children,
  hintAccessibilityLabel,
  focusTitle = false,
  live = false,
}: MessageProps) {
  const { colors, spacing, type } = useTheme();
  // Title and hint are one element for results (focused) and progress (live), see below.
  const grouped = live || focusTitle;
  const summaryRef = useRef<ComponentRef<typeof View>>(null);
  // Keyed by the title: focused on mount, and again when a result's title changes while it
  // stays mounted (one result after another, e.g. "Couldn't load" → Retry → "Not found"). Never a
  // live message turned result: Message's key mounts the result fresh (see there).
  useFocusOnChange(summaryRef, focusTitle ? title : null);
  // What a screen reader says for the group: one sentence, no ".." before the role.
  const spoken = spokenText([title, hintAccessibilityLabel ?? hint]);
  useAnnounceOnIos(live ? spoken : '');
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
      {/* `grouped`: title and hint are ONE accessible element, read as one sentence ("Paid,
          €8.20 · You can show this screen at the till"; "Taking longer than usual, Keep this
          screen open …") with the heading role, so heading navigation still finds it.
          When `live` it is also a polite live region: TalkBack reads it when it appears and
          whenever its text changes, e.g. "Still being checked" after "Taking longer" with the
          same hint. It must be an element of its own for that: a plain wrapper View is
          flattened away by the renderer, and TalkBack then said nothing (tried).
          Its label is `spoken`: TalkBack's own joining read "… at the till.. Heading".
          Not the buttons or the spinner below: those are not news. */}
      <View
        ref={summaryRef}
        accessible={grouped}
        {...(grouped && { accessibilityLabel: spoken })}
        accessibilityRole={grouped ? 'header' : 'none'}
        accessibilityLiveRegion={live ? 'polite' : 'none'}
        style={{ gap: spacing.lg }}
      >
        <Text accessibilityRole="header" style={[type.titleLarge, { color: colors.onSurface }]}>
          {title}
        </Text>
        {hint !== undefined && (
          <Text
            accessibilityLabel={hintAccessibilityLabel}
            style={[type.bodyLarge, { color: colors.onSurfaceVariant }]}
          >
            {hint}
          </Text>
        )}
      </View>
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

/** Home, replacing the pay screen: Back from home must not lead into a finished payment. */
function HomeButton() {
  const { t } = useTranslation();
  const router = useRouter();
  return <Button label={t('pay.done')} onPress={() => router.replace('/')} />;
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  message: { flex: 1, justifyContent: 'center' },
  divider: { height: StyleSheet.hairlineWidth },
  card: { borderRadius: 12, gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center' },
});
