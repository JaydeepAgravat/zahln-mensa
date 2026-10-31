// The right third of the menu screen: the basket with − / + per line, the three totals, and
// "Clear" / "Ring up".
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import type { CreateOrder } from '@mensa/api';
import { formatCents } from '@mensa/domain';
import { moneyLocaleFor, useTranslation, type Language } from '@mensa/i18n';
import { Button, useTheme } from '@mensa/ui';
import type { ComponentProps, ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { PRICE_GROUPS, totalsLabel } from '@/a11y/labels';
import {
  canIncrement,
  MAX_LINES,
  MAX_QUANTITY,
  toCreateOrder,
  totals,
  type Basket,
  type BasketAction,
  type PricedLine,
} from './basket';
import { itemName } from './mensa';

interface BasketPanelProps {
  basket: Basket;
  /** The basket joined with the menu (pricedLines). */
  lines: readonly PricedLine[];
  language: Language;
  dispatch: (action: BasketAction) => void;
  /** "Ring up": receives the POST /orders body for the current lines. */
  onRingUp: (order: CreateOrder) => void;
  /**
   * True while the order is being created or its failure is shown. Every edit is disabled
   * then: "Try again" resends the SAME key with the SAME lines (another body under that key
   * would be refused as idempotency_mismatch), so the basket on screen must stay the basket
   * that was sent. "Discard" unlocks it.
   */
  locked: boolean;
  /** POST /orders is out: the Ring up button says "busy" (and shows it). */
  busy: boolean;
  /** Shown above the buttons: the failure with "Try again" / "Discard". */
  notice?: ReactNode;
}

export function BasketPanel({
  basket,
  lines,
  language,
  dispatch,
  onRingUp,
  locked,
  busy,
  notice,
}: BasketPanelProps) {
  const { t } = useTranslation();
  const { colors, spacing, type } = useTheme();
  const locale = moneyLocaleFor(language);
  const sums = totals(lines);
  const empty = lines.length === 0;

  return (
    <View
      style={[
        styles.panel,
        { backgroundColor: colors.surfaceContainer, borderLeftColor: colors.outlineVariant },
      ]}
    >
      <Text
        accessibilityRole="header"
        style={[type.titleLarge, { color: colors.onSurface, padding: spacing.lg }]}
      >
        {t('till.basket.title')}
      </Text>

      <ScrollView contentContainerStyle={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}>
        {empty && (
          <Text style={[type.bodyLarge, { color: colors.onSurfaceVariant }]}>
            {t('till.basket.empty')}
          </Text>
        )}
        {lines.map(({ item, quantity }) => {
          const name = itemName(item, language);
          return (
            <View key={item.id} style={[styles.line, { gap: spacing.sm }]}>
              {/* Name and quantity as one sentence: "Kaffee, Menge 2". */}
              <View
                accessible
                accessibilityLabel={t('till.basket.lineA11y', { name, quantity })}
                style={styles.lineText}
              >
                <Text style={[type.bodyLarge, { color: colors.onSurface }]}>{name}</Text>
              </View>
              <StepButton
                // At 1 the "−" removes the line, so it shows a bin and says so.
                icon={quantity === 1 ? 'delete-outline' : 'remove'}
                label={t('till.basket.less', { name })}
                {...(quantity === 1 ? { hint: t('till.basket.removeHint') } : {})}
                disabled={locked}
                onPress={() => dispatch({ type: 'decrement', itemId: item.id })}
              />
              <Text
                // The number is already in the line's label; read once, not twice.
                accessibilityElementsHidden
                importantForAccessibility="no"
                style={[type.titleMedium, styles.quantity, { color: colors.onSurface }]}
              >
                {quantity}
              </Text>
              <StepButton
                icon="add"
                label={t('till.basket.more', { name })}
                disabled={locked || !canIncrement(basket, item.id)}
                onPress={() => dispatch({ type: 'increment', itemId: item.id })}
              />
            </View>
          );
        })}
        {basket.length >= MAX_LINES && (
          <Text style={[type.bodyMedium, { color: colors.onSurfaceVariant }]}>
            {t('till.basket.full', { lines: MAX_LINES, quantity: MAX_QUANTITY })}
          </Text>
        )}
      </ScrollView>

      <View
        style={[
          styles.footer,
          { padding: spacing.lg, gap: spacing.md, borderTopColor: colors.outlineVariant },
        ]}
      >
        {/* The three totals as ONE element with one sentence. Not a live region: it changes on
            every tap, and a screen reader would read all three amounts after each "+", talking
            over the cashier's next tap. Whoever wants the totals moves to them. */}
        <View accessible accessibilityLabel={totalsLabel(sums, t, language)} style={{ gap: 4 }}>
          <Text style={[type.titleMedium, { color: colors.onSurface }]}>
            {t('till.totals.title')}
          </Text>
          {PRICE_GROUPS.map((group) => (
            <View key={group} style={styles.total}>
              <Text style={[type.bodyLarge, { color: colors.onSurfaceVariant }]}>
                {t(`priceGroup.${group}`)}
              </Text>
              <Text style={[type.titleMedium, styles.amount, { color: colors.onSurface }]}>
                {formatCents(sums[group], locale)}
              </Text>
            </View>
          ))}
          <Text style={[type.labelMedium, { color: colors.onSurfaceVariant }]}>
            {t('till.totals.hint')}
          </Text>
        </View>
        {notice}
        <View style={[styles.actions, { gap: spacing.md }]}>
          <View style={styles.action}>
            <Button
              variant="outlined"
              label={t('till.clear')}
              disabled={empty || locked}
              onPress={() => dispatch({ type: 'clear' })}
            />
          </View>
          <View style={styles.action}>
            <Button
              label={busy ? t('till.ringUp.creating') : t('till.ringUp.action')}
              // Nothing to ring up yet: an order needs at least one line (the spec's minItems: 1).
              // Disabled while locked too, so a second tap cannot start a second order.
              disabled={empty || locked}
              busy={busy}
              onPress={() => onRingUp(toCreateOrder(lines))}
            />
          </View>
        </View>
      </View>
    </View>
  );
}

interface StepButtonProps {
  icon: ComponentProps<typeof MaterialIcons>['name'];
  label: string;
  hint?: string;
  disabled?: boolean;
  onPress: () => void;
}

/** A round 48 dp icon button for − and +. */
function StepButton({ icon, label, hint, disabled = false, onPress }: StepButtonProps) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.step,
        { borderColor: colors.outline },
        disabled ? { opacity: 0.38 } : pressed && { backgroundColor: colors.surfaceContainerHigh },
      ]}
    >
      <MaterialIcons name={icon} size={24} color={colors.primary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // A third of the width (the menu takes the other two), with a line on its left.
  panel: { flex: 1, borderLeftWidth: 1 },
  line: { flexDirection: 'row', alignItems: 'center', minHeight: 56 },
  lineText: { flex: 1 },
  quantity: { minWidth: 32, textAlign: 'center', fontVariant: ['tabular-nums'] },
  step: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footer: { borderTopWidth: 1 },
  total: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  amount: { fontVariant: ['tabular-nums'] },
  actions: { flexDirection: 'row' },
  action: { flex: 1 },
});
