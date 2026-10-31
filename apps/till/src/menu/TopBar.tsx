// The till's own top bar: where am I (mensa and till), the language switch, and the screen's
// action on the right ("Sign out" on the menu, "New order" on the QR screen), with an optional
// second one before it ("Refunds" on the menu).
// Drawn by the screen instead of a native header: a header bar would spend a full row on a
// title, while the landscape tablet has room for everything on one line.
import { Button, LanguageSwitch, useTheme } from '@mensa/ui';
import { saveLanguage } from '@mensa/ui/storage';
import { StyleSheet, Text, View } from 'react-native';
import { keyValueStorage } from '@/storage/appStorage';

interface TopBarProps {
  /** "Mensa am Campus". */
  title: string;
  /** "Kasse 1", or null while unknown. */
  subtitle: string | null;
  /** The action on the right. */
  action: { label: string; onPress: () => void };
  /** A second action, left of it. Outlined too: neither is the screen's main task. */
  secondary?: { label: string; onPress: () => void } | undefined;
}

export function TopBar({ title, subtitle, action, secondary }: TopBarProps) {
  const { colors, spacing, type } = useTheme();
  return (
    <View
      style={[
        styles.bar,
        {
          paddingHorizontal: spacing.xl,
          paddingVertical: spacing.md,
          gap: spacing.lg,
          borderBottomColor: colors.outlineVariant,
        },
      ]}
    >
      <View style={styles.where}>
        <Text
          accessibilityRole="header"
          numberOfLines={1}
          style={[type.titleLarge, { color: colors.onSurface }]}
        >
          {title}
        </Text>
        {subtitle !== null && (
          <Text numberOfLines={1} style={[type.bodyMedium, { color: colors.onSurfaceVariant }]}>
            {subtitle}
          </Text>
        )}
      </View>
      {/* Saved in the till's MMKV, so the next start (or page load) uses it too. */}
      <LanguageSwitch onChange={(language) => saveLanguage(keyValueStorage(), language)} />
      {secondary !== undefined && (
        <View style={styles.action}>
          <Button variant="outlined" label={secondary.label} onPress={secondary.onPress} />
        </View>
      )}
      {/* A fixed width: the shared Button stretches to fill its parent. */}
      <View style={styles.action}>
        <Button variant="outlined" label={action.label} onPress={action.onPress} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1 },
  // Takes the space left by the switch and the button; long names are cut with "…".
  where: { flex: 1 },
  action: { minWidth: 160 },
});
