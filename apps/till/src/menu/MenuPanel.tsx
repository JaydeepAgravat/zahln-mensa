// The left two thirds of the menu screen: every item of the cashier's mensa as a row with its
// name in the app language and the three prices. A tap anywhere on a row adds one to the basket.
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import type { MenuItem } from '@mensa/api';
import { cents, formatCents } from '@mensa/domain';
import { moneyLocaleFor, useTranslation, type Language } from '@mensa/i18n';
import { useTheme } from '@mensa/ui';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { menuRowLabel, PRICE_GROUPS } from '@/a11y/labels';
import { canAdd, type Basket } from './basket';
import { itemName } from './mensa';

interface MenuPanelProps {
  items: readonly MenuItem[];
  basket: Basket;
  language: Language;
  /**
   * True while an order is being created or its failure is shown: the basket is what that
   * request sends, so it must not change under it (see BasketPanel).
   */
  locked: boolean;
  onAdd: (itemId: string) => void;
}

export function MenuPanel({ items, basket, language, locked, onAdd }: MenuPanelProps) {
  const { t } = useTranslation();
  const { colors, spacing, type } = useTheme();
  const locale = moneyLocaleFor(language);
  // Shared by the header and every row, so the columns line up.
  const cell = [type.titleMedium, styles.price, { color: colors.onSurface }];

  return (
    <View style={styles.panel}>
      <Text
        accessibilityRole="header"
        style={[type.titleLarge, { color: colors.onSurface, padding: spacing.lg }]}
      >
        {t('till.menu.title')}
      </Text>
      {/* Column headers for the eye only: each row's spoken label already names every group,
          and a screen reader would read these four words as a row of their own. */}
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[
          styles.row,
          styles.header,
          { paddingHorizontal: spacing.lg, gap: spacing.md, borderColor: colors.outlineVariant },
        ]}
      >
        <Text style={[type.labelLarge, styles.name, { color: colors.onSurfaceVariant }]}>
          {t('till.menu.dish')}
        </Text>
        {PRICE_GROUPS.map((group) => (
          <Text
            key={group}
            style={[type.labelLarge, styles.price, { color: colors.onSurfaceVariant }]}
          >
            {t(`priceGroup.${group}`)}
          </Text>
        ))}
        <View style={styles.plus} />
      </View>

      <ScrollView>
        {items.map((item) => {
          const enabled = !locked && canAdd(basket, item.id);
          return (
            <Pressable
              key={item.id}
              // One element per row for screen readers: "Kaffee, Studierende 1,10 €, …, hinzufügen".
              accessible
              accessibilityRole="button"
              accessibilityLabel={menuRowLabel(item, t, language)}
              accessibilityHint={t('till.menu.rowHint')}
              // Greyed out at a cap (20 of this item, or 20 lines and this one is new) and while
              // the basket is locked: a tap would do nothing, and the cashier should see that.
              accessibilityState={{ disabled: !enabled }}
              disabled={!enabled}
              onPress={() => onAdd(item.id)}
              style={({ pressed }) => [
                styles.row,
                styles.item,
                {
                  paddingHorizontal: spacing.lg,
                  gap: spacing.md,
                  borderColor: colors.outlineVariant,
                },
                pressed && { backgroundColor: colors.surfaceContainer },
                !enabled && { opacity: 0.38 },
              ]}
            >
              <Text style={[type.bodyLarge, styles.name, { color: colors.onSurface }]}>
                {itemName(item, language)}
              </Text>
              {PRICE_GROUPS.map((group) => (
                <Text key={group} style={cell}>
                  {formatCents(cents(item.prices[group]), locale)}
                </Text>
              ))}
              {/* The visible "+": part of the row's button, not a second target. */}
              <View style={[styles.plus, { backgroundColor: colors.primaryContainer }]}>
                <MaterialIcons name="add" size={24} color={colors.onPrimaryContainer} />
              </View>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1 },
  header: { minHeight: 40 },
  // 64 dp rows: a large target (the minimum is 48) for a cashier tapping fast.
  item: { minHeight: 64 },
  name: { flex: 1 },
  // Fixed-width, right-aligned, same-width digits: the cents line up down the column.
  price: { width: 112, textAlign: 'right', fontVariant: ['tabular-nums'] },
  plus: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
});
