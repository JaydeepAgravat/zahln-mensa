// "/history/<paymentId>": one payment with everything the server knows about it: status,
// amount, where and when, what was bought, refunds, and the timeline of every state change.
// Only reachable when signed in (the guard in app/_layout.tsx). Opened from a History row.
//
// GET /payments/{id} is read under ['payment', id], the same key the pay screen polls, so a
// payment just paid opens here from the cache. While the payment or a refund is still being
// processed, the screen keeps reading (detailPollMs); every read is merged by version.
import { isApiRequestError, paymentQuery, type PaymentDetail } from '@mensa/api';
import { cents, formatCents, type MoneyLocale } from '@mensa/domain';
import { moneyLocaleFor, pickLanguage, useTranslation, type Language } from '@mensa/i18n';
import { paymentStatus, refundStatus } from '@mensa/tokens';
import { replaceEqualDeep, useQuery } from '@tanstack/react-query';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { itemAccessibilityLabel } from '@/a11y/labels';
import { api } from '@/api';
import { Button } from '@/components/Button';
import { StateMessage } from '@/components/StateMessage';
import { StatusChip } from '@/components/StatusChip';
import { formatDateTime } from '@/format/dateTime';
import { detailPollMs, eventLabelKey, mergeDetail } from '@/history/detail';
import { useTheme } from '@/theme';

export default function PaymentScreen() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <SafeAreaView edges={['bottom']} style={styles.screen}>
      <Stack.Screen options={{ title: t('detail.title') }} />
      {/* key: opening another payment gives a fresh query, never the old payment's state. */}
      <Detail key={id} paymentId={id} />
    </SafeAreaView>
  );
}

function Detail({ paymentId }: { paymentId: string }) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const router = useRouter();
  const language = pickLanguage([i18n.language]);
  const query = useQuery({
    ...paymentQuery(api, paymentId),
    // Version guard, as on the list: a stale read never replaces a newer one. The cast is
    // safe for the same reason (TanStack only passes this query's own data); replaceEqualDeep
    // keeps unchanged parts as the same objects.
    structuralSharing: (oldData, newData) =>
      replaceEqualDeep(
        oldData,
        mergeDetail(oldData as PaymentDetail | undefined, newData as PaymentDetail),
      ),
    refetchInterval: (polled) =>
      detailPollMs(
        polled.state.data,
        polled.state.dataUpdateCount + polled.state.errorUpdateCount - 1,
      ),
  });

  if (query.data !== undefined) {
    return <DetailView detail={query.data} language={language} />;
  }
  if (query.isError) {
    if (isNotFound(query.error)) {
      return (
        <StateMessage
          icon="search-off"
          title={t('detail.notFound')}
          hint={t('detail.notFoundHint')}
        >
          <Button
            label={t('detail.backToHistory')}
            // dismissTo: back to the History already in the stack; when the screen was opened by
            // a deep link with no History behind it, this screen is replaced by History instead.
            onPress={() => router.dismissTo('/history')}
          />
        </StateMessage>
      );
    }
    return (
      <StateMessage
        icon="cloud-off"
        title={t('detail.loadFailed')}
        hint={t('detail.loadFailedHint')}
      >
        <Button
          label={t('common.retry')}
          disabled={query.isFetching}
          onPress={() => void query.refetch()}
        />
      </StateMessage>
    );
  }
  return (
    <View style={styles.center}>
      <ActivityIndicator size="large" color={colors.primary} />
    </View>
  );
}

/** 404 not_found: no such payment, or (the server does not say which) not this payer's. */
function isNotFound(error: unknown): boolean {
  return (
    isApiRequestError(error) &&
    error.failure.kind === 'http' &&
    error.failure.problem.code === 'not_found'
  );
}

/**
 * Server cents as money text. A broken amount (a fraction, a negative) shows as "–" instead of
 * crashing the screen: cents() would throw, and a wrong number must never look like money.
 */
function money(value: number, locale: MoneyLocale): string {
  return Number.isSafeInteger(value) && value >= 0 ? formatCents(cents(value), locale) : '–';
}

function DetailView({ detail, language }: { detail: PaymentDetail; language: Language }) {
  const { t } = useTranslation();
  const { colors, spacing, type } = useTheme();
  const locale = moneyLocaleFor(language);

  return (
    <ScrollView contentContainerStyle={{ padding: spacing.lg, gap: spacing.xl }}>
      <View style={{ gap: spacing.sm }}>
        {/* Green "Confirmed" only for status confirmed: the chip comes from the status. */}
        <StatusChip status={paymentStatus[detail.status]} />
        <Text style={[type.displaySmall, { color: colors.onSurface }]}>
          {money(detail.amountCents, locale)}
        </Text>
        <Text accessibilityRole="header" style={[type.titleLarge, { color: colors.onSurface }]}>
          {t('pay.place', { mensa: detail.mensa.name, till: detail.till.name })}
        </Text>
        <Text style={[type.bodyLarge, { color: colors.onSurfaceVariant }]}>
          {formatDateTime(detail.createdAt, language)}
        </Text>
        {detail.refundedAmountCents > 0 && (
          <Text style={[type.titleMedium, { color: colors.onSurface }]}>
            {t('detail.refunded', { amount: money(detail.refundedAmountCents, locale) })}
          </Text>
        )}
      </View>

      <Section title={t('pay.items')}>
        {detail.items.map((item) => (
          <Text
            key={item.itemId}
            // "2 times …", as on the pay screen.
            accessibilityLabel={itemAccessibilityLabel(item.quantity, item.name[language], t)}
            style={[type.bodyLarge, { color: colors.onSurface }]}
          >
            {t('pay.item', { quantity: item.quantity, name: item.name[language] })}
          </Text>
        ))}
      </Section>

      {detail.refunds.length > 0 && (
        <Section title={t('detail.refunds')}>
          {detail.refunds.map((refund) => (
            <View
              key={refund.id}
              // One stop per refund for screen readers: "Refunded, €1.00, 29 Oct 2026, 10:56".
              accessible
              style={[styles.card, { borderColor: colors.outlineVariant, padding: spacing.md }]}
            >
              <View style={styles.line}>
                <StatusChip status={refundStatus[refund.status]} />
                <Text style={[type.titleMedium, { color: colors.onSurface }]}>
                  {money(refund.amountCents, locale)}
                </Text>
              </View>
              <Text style={[type.bodyMedium, { color: colors.onSurfaceVariant }]}>
                {formatDateTime(refund.createdAt, language)}
              </Text>
              {refund.reason !== null && refund.reason !== '' && (
                <Text style={[type.bodyMedium, { color: colors.onSurfaceVariant }]}>
                  {t('detail.refundReason', { reason: refund.reason })}
                </Text>
              )}
            </View>
          ))}
        </Section>
      )}

      <Section title={t('detail.timeline')}>
        {detail.history.map((event, index) => {
          const key = eventLabelKey(event.type);
          // A kind this app does not know yet: show the server's word rather than nothing.
          const label = key === null ? event.type : t(key);
          return (
            // Events have no id; the server sends them oldest first and never reorders them.
            <View key={`${event.at}-${index}`} accessible style={{ gap: 2 }}>
              <Text style={[type.bodyLarge, { color: colors.onSurface }]}>
                {event.amountCents === null
                  ? label
                  : t('detail.eventAmount', { label, amount: money(event.amountCents, locale) })}
              </Text>
              <Text style={[type.bodyMedium, { color: colors.onSurfaceVariant }]}>
                {formatDateTime(event.at, language)}
              </Text>
            </View>
          );
        })}
      </Section>
    </ScrollView>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const { colors, spacing, type } = useTheme();
  return (
    <View style={{ gap: spacing.sm }}>
      <Text
        accessibilityRole="header"
        style={[type.titleMedium, { color: colors.onSurfaceVariant }]}
      >
        {title}
      </Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  card: { borderWidth: 1, borderRadius: 12, gap: 4 },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
});
