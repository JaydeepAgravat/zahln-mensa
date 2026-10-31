// "/refunds/<paymentId>": one payment of this till and its refunds. Left: the payment (amount,
// group, payer, time, status), the refunds so far and what can still be refunded. Right: the
// form, or the refund on its way and its result. Only reachable when signed in (the guard in
// app/_layout.tsx); the layout also opens it after a restart for a refund that was out.
//
// The flow is useRefundIntent (src/refunds): the domain's refund reducer, driven like the
// student's pay flow. This file only draws the state and turns taps into events.
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import type { PaymentDetail } from '@mensa/api';
import { cents, formatCents, type Cents } from '@mensa/domain';
import { moneyLocaleFor, pickLanguage, useTranslation } from '@mensa/i18n';
import { paymentStatus, refundStatus } from '@mensa/tokens';
import { Button, StateMessage, StatusChip, useAnnounceOnIos, useTheme } from '@mensa/ui';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState, type ComponentProps, type ReactNode } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { paymentTime } from '@/a11y/labels';
import { serverClock } from '@/api';
import { TopBar } from '@/menu/TopBar';
import { formatBerlinDateTime } from '@/refunds/berlinTime';
import { failSentenceKey, refundBlock } from '@/refunds/detail';
import { RefundForm } from '@/refunds/RefundForm';
import type { RefundScreen } from '@/refunds/screen';
import { useRefundIntent } from '@/refunds/useRefundIntent';
import { useSession } from '@/session/useSession';
import { refundIntentStore } from '@/storage/appStorage';

export default function RefundDetail() {
  const session = useSession();
  const { paymentId } = useLocalSearchParams<{ paymentId: string }>();
  // The guard only shows this screen while signed in; the check is for TypeScript and for the
  // one render between a sign-out and the guard acting on it.
  if (session.status !== 'signedIn') return null;
  return <Detail paymentId={paymentId} owner={session.username} />;
}

function Detail({ paymentId, owner }: { paymentId: string; owner: string }) {
  const { t } = useTranslation();
  const { colors, spacing, type } = useTheme();
  const router = useRouter();
  const flow = useRefundIntent(paymentId, owner);
  const { payment, query, screen } = flow;

  // An unfinished refund of this cashier for ANOTHER payment, read once when the screen opens.
  // The disk has one slot: a second refund would overwrite the first one's key, and the first
  // could no longer be resumed safely. So that one is finished first.
  const [other] = useState(() => {
    const saved = refundIntentStore().read();
    return saved !== null && saved.owner === owner && saved.paymentId !== paymentId ? saved : null;
  });

  /**
   * Back to the list: pops to it when it is underneath (opened from the list), else replaces
   * this screen with it (opened by a resume after a restart, on top of the menu; or a reload
   * on the web), so "Back to the list" always lands on the list, never on the menu.
   */
  function backToList() {
    router.dismissTo('/refunds');
  }

  function body() {
    if (payment === undefined) {
      if (query.isError) {
        return (
          <StateMessage
            icon="cloud-off"
            title={t('till.refunds.detail.loadFailed')}
            hint={t('till.refunds.detail.loadFailedHint')}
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
            {t('till.refunds.detail.loading')}
          </Text>
        </View>
      );
    }
    return (
      <View style={styles.panes}>
        <ScrollView
          style={styles.left}
          contentContainerStyle={{ padding: spacing.xl, gap: spacing.lg }}
        >
          <PaymentSummary payment={payment} />
        </ScrollView>
        <View
          style={[
            styles.right,
            { backgroundColor: colors.surfaceContainer, borderLeftColor: colors.outlineVariant },
          ]}
        >
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ padding: spacing.xl, gap: spacing.lg }}
          >
            <RefundPane
              screen={screen}
              payment={payment}
              other={other}
              onAmount={(amountCents) => flow.dispatch({ type: 'AMOUNT_CHANGED', amountCents })}
              onSubmit={flow.request}
              onAgain={() => {
                if (flow.read !== undefined) flow.dispatch({ type: 'OPEN', payment: flow.read });
              }}
              onDone={backToList}
              onOpenOther={(id) => router.replace(`/refunds/${id}`)}
            />
          </ScrollView>
        </View>
      </View>
    );
  }

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.surface }]}>
      <TopBar
        title={payment?.mensa.name ?? t('till.refunds.title')}
        subtitle={payment?.till.name ?? null}
        action={{ label: t('till.refunds.back'), onPress: backToList }}
      />
      {body()}
    </SafeAreaView>
  );
}

/** The payment as the server last described it. */
function PaymentSummary({ payment }: { payment: PaymentDetail }) {
  const { t, i18n } = useTranslation();
  const { colors, spacing, type } = useTheme();
  const language = pickLanguage([i18n.language]);
  const locale = moneyLocaleFor(language);
  const money = (amount: number) => formatCents(cents(amount), locale);
  return (
    <>
      <View style={[styles.heading, { gap: spacing.md }]}>
        <Text
          accessibilityRole="header"
          selectable
          style={[type.titleLarge, styles.grow, { color: colors.onSurface }]}
        >
          {t('till.refunds.detail.title', { id: payment.id })}
        </Text>
        <StatusChip status={paymentStatus[payment.status]} />
      </View>
      {/* One element for screen readers, like the paid panel: "€6.00, Guest, Test Guest". */}
      <View accessible style={{ gap: spacing.xs }}>
        <Text style={[type.displaySmall, styles.amount, { color: colors.onSurface }]}>
          {money(payment.amountCents)}
        </Text>
        <Text style={[type.titleLarge, { color: colors.onSurface }]}>
          {t(`priceGroup.${payment.priceGroup}`)}
        </Text>
        <Text style={[type.bodyLarge, { color: colors.onSurfaceVariant }]}>
          {payment.payer.displayName}
        </Text>
      </View>
      <View style={{ gap: spacing.xs }}>
        <Text style={[type.bodyLarge, { color: colors.onSurface }]}>
          {t('till.refunds.detail.paidAt', {
            time: formatBerlinDateTime(payment.createdAt, language),
          })}
        </Text>
        <Text selectable style={[type.bodyMedium, { color: colors.onSurfaceVariant }]}>
          {t('till.refunds.detail.order', { id: payment.orderId })}
        </Text>
      </View>

      <Text accessibilityRole="header" style={[type.titleMedium, { color: colors.onSurface }]}>
        {t('till.refunds.detail.refundsTitle')}
      </Text>
      {payment.refunds.length === 0 ? (
        <Text style={[type.bodyLarge, { color: colors.onSurfaceVariant }]}>
          {t('till.refunds.detail.noRefunds')}
        </Text>
      ) : (
        payment.refunds.map((refund) => (
          <View key={refund.id} style={[styles.refund, { gap: spacing.md }]}>
            <View style={styles.grow}>
              <Text style={[type.bodyLarge, styles.amount, { color: colors.onSurface }]}>
                {t('till.refunds.detail.refundLine', {
                  amount: money(refund.amountCents),
                  time: paymentTime(refund.createdAt, language, serverClock.now()),
                })}
              </Text>
              {refund.reason !== null && refund.reason !== undefined && refund.reason !== '' && (
                <Text style={[type.bodyMedium, { color: colors.onSurfaceVariant }]}>
                  {t('till.refunds.detail.refundReason', { reason: refund.reason })}
                </Text>
              )}
            </View>
            <StatusChip status={refundStatus[refund.status]} />
          </View>
        ))
      )}
      <Text style={[type.titleMedium, styles.amount, { color: colors.onSurface }]}>
        {t('till.refunds.detail.refundable', { amount: money(payment.refundableAmountCents) })}
      </Text>
    </>
  );
}

interface RefundPaneProps {
  screen: RefundScreen;
  payment: PaymentDetail;
  other: { paymentId: string; amountCents: Cents } | null;
  onAmount: (amount: Cents | null) => void;
  onSubmit: (note: string | null) => void;
  /** After a refusal: the form again, with the payment as it is now. */
  onAgain: () => void;
  onDone: () => void;
  onOpenOther: (paymentId: string) => void;
}

/** The right side: whatever the refund flow is doing now. */
function RefundPane({
  screen,
  payment,
  other,
  onAmount,
  onSubmit,
  onAgain,
  onDone,
  onOpenOther,
}: RefundPaneProps) {
  const { t, i18n } = useTranslation();
  const { spacing } = useTheme();
  const locale = moneyLocaleFor(pickLanguage([i18n.language]));
  const money = (amount: number) => formatCents(cents(amount), locale);
  const { flow, earlier, notice } = screen;

  if (earlier !== null) {
    return (
      <Waiting
        title={t('till.refunds.earlier.checking', { amount: money(earlier.saved.amountCents) })}
        hint={t('till.refunds.earlier.checkingHint')}
        chip
      />
    );
  }

  switch (flow.kind) {
    case 'idle':
      return <Waiting title={t('till.refunds.detail.loading')} />;
    case 'entering': {
      const block = refundBlock(payment, serverClock.now());
      return (
        <View style={{ gap: spacing.lg }}>
          {notice !== null && (
            <Notice
              tone={notice.outcome === 'completed' ? 'success' : 'warning'}
              text={t(`till.refunds.earlier.${notice.outcome}`, {
                amount: money(notice.amountCents),
              })}
            />
          )}
          {block !== null ? (
            <Blocked block={block} />
          ) : other !== null ? (
            <View style={{ gap: spacing.md }}>
              <Notice
                tone="warning"
                text={t('till.refunds.otherOpen', {
                  amount: money(other.amountCents),
                  id: other.paymentId,
                })}
              />
              <Button
                label={t('till.refunds.otherOpenAction')}
                onPress={() => onOpenOther(other.paymentId)}
              />
            </View>
          ) : (
            <RefundForm
              refundable={flow.payment.refundableAmountCents}
              onAmount={onAmount}
              onSubmit={onSubmit}
            />
          )}
        </View>
      );
    }
    case 'requesting': {
      // After a lost answer or a 503 the same refund is sent again; say so, with the attempt.
      const retrying = flow.attempt > 1 || flow.outcomeUnknown;
      return (
        <Waiting
          title={
            retrying
              ? t('till.refunds.retrying', { attempt: flow.attempt })
              : t('till.refunds.requesting')
          }
        />
      );
    }
    case 'pending':
      return (
        <Waiting title={t('till.refunds.pending')} hint={t('till.refunds.pendingHint')} chip />
      );
    case 'completed':
      return <Completed amount={money(flow.refund.amountCents)} onDone={onDone} />;
    case 'failed': {
      const sentence = t(failSentenceKey(flow.reason), {
        // 409: what can still be refunded, from the read made after the refusal.
        amount: money(payment.refundableAmountCents),
        code: flow.code,
      });
      return (
        <View style={{ gap: spacing.lg }}>
          <ErrorBlock title={t('till.refunds.failedTitle')} text={sentence} />
          {payment.status === 'confirmed' && payment.refundableAmountCents > 0 && (
            <Button label={t('till.refunds.newAmount')} onPress={onAgain} />
          )}
          <Button variant="outlined" label={t('till.refunds.done')} onPress={onDone} />
        </View>
      );
    }
  }
}

/** A spinner with one sentence, a polite live region: read once when it appears or changes. */
function Waiting({ title, hint, chip }: { title: string; hint?: string; chip?: boolean }) {
  const { colors, spacing, type } = useTheme();
  useAnnounceOnIos(title);
  return (
    <View style={[styles.waiting, { gap: spacing.lg }]}>
      <ActivityIndicator size="large" color={colors.primary} />
      <View
        accessible
        accessibilityLiveRegion="polite"
        style={[styles.waiting, { gap: spacing.sm }]}
      >
        <Text style={[type.titleLarge, styles.centered, { color: colors.onSurface }]}>{title}</Text>
        {hint !== undefined && (
          <Text style={[type.bodyLarge, styles.centered, { color: colors.onSurfaceVariant }]}>
            {hint}
          </Text>
        )}
      </View>
      {chip === true && <StatusChip status={refundStatus.pending} />}
    </View>
  );
}

/** The green result, said once (iOS announcement, Android live region on the title). */
function Completed({ amount, onDone }: { amount: string; onDone: () => void }) {
  const { t } = useTranslation();
  const { colors, spacing, type } = useTheme();
  const title = t('till.refunds.completed', { amount });
  useAnnounceOnIos(title);
  return (
    <View style={[styles.waiting, { gap: spacing.lg }]}>
      <MaterialIcons
        name="check-circle"
        size={72}
        color={colors.success}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      />
      <Text
        accessibilityRole="header"
        accessibilityLiveRegion="polite"
        style={[type.displaySmall, styles.centered, { color: colors.success }]}
      >
        {title}
      </Text>
      <StatusChip status={refundStatus.completed} />
      <Text style={[type.bodyLarge, styles.centered, { color: colors.onSurfaceVariant }]}>
        {t('till.refunds.completedHint')}
      </Text>
      <View style={styles.stretch}>
        <Button large label={t('till.refunds.done')} onPress={onDone} />
      </View>
    </View>
  );
}

/** Why there is no form: the server's numbers say nothing can be refunded. */
function Blocked({ block }: { block: NonNullable<ReturnType<typeof refundBlock>> }) {
  const { t } = useTranslation();
  const text = t(`till.refunds.block.${block}`);
  if (block === 'fullyRefunded') {
    return <Notice tone="success" text={text} icon="check-circle" />;
  }
  return <Notice tone="neutral" text={text} icon="info-outline" />;
}

type IconName = ComponentProps<typeof MaterialIcons>['name'];

/** Icon + words + colour, never colour alone. */
function Notice({
  tone,
  text,
  icon,
}: {
  tone: 'success' | 'warning' | 'neutral';
  text: string;
  icon?: IconName;
}) {
  const { colors, spacing, type } = useTheme();
  const palette = {
    success: { bg: colors.successContainer, fg: colors.onSuccessContainer, icon: 'check-circle' },
    warning: {
      bg: colors.warningContainer,
      fg: colors.onWarningContainer,
      icon: 'hourglass-empty',
    },
    neutral: { bg: colors.surfaceContainerHigh, fg: colors.onSurface, icon: 'info-outline' },
  } as const;
  const { bg, fg } = palette[tone];
  return (
    <View
      accessible
      accessibilityLiveRegion="polite"
      style={[styles.notice, { backgroundColor: bg, padding: spacing.md, gap: spacing.md }]}
    >
      <MaterialIcons
        name={icon ?? palette[tone].icon}
        size={24}
        color={fg}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      />
      <Text style={[type.bodyLarge, styles.grow, { color: fg }]}>{text}</Text>
    </View>
  );
}

/** A refusal: an alert, so a screen reader reads it at once. */
function ErrorBlock({ title, text }: { title: string; text: string }): ReactNode {
  const { colors, spacing, type } = useTheme();
  useAnnounceOnIos(text);
  return (
    <View
      accessible
      accessibilityRole="alert"
      accessibilityLiveRegion="assertive"
      style={[
        styles.notice,
        { backgroundColor: colors.errorContainer, padding: spacing.md, gap: spacing.md },
      ]}
    >
      <MaterialIcons
        name="error-outline"
        size={24}
        color={colors.onErrorContainer}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      />
      <View style={[styles.grow, { gap: spacing.xs }]}>
        <Text style={[type.titleMedium, { color: colors.onErrorContainer }]}>{title}</Text>
        <Text style={[type.bodyLarge, { color: colors.onErrorContainer }]}>{text}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  retry: { alignSelf: 'center', minWidth: 200 },
  panes: { flex: 1, flexDirection: 'row' },
  left: { flex: 1 },
  right: { flex: 1, borderLeftWidth: 1 },
  heading: { flexDirection: 'row', alignItems: 'center' },
  grow: { flex: 1 },
  amount: { fontVariant: ['tabular-nums'] },
  refund: { flexDirection: 'row', alignItems: 'center' },
  waiting: { alignItems: 'center', alignSelf: 'stretch' },
  centered: { textAlign: 'center' },
  stretch: { alignSelf: 'stretch' },
  notice: { flexDirection: 'row', alignItems: 'center', borderRadius: 12 },
});
