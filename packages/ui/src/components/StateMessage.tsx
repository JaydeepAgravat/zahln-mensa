// A centred icon, title, hint and actions, for the states of a screen that are not its content:
// loading failed, nothing there yet, not found. (The pay screen has its own, richer one.)
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import type { ComponentProps, ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme';

interface StateMessageProps {
  icon: ComponentProps<typeof MaterialIcons>['name'];
  title: string;
  hint?: string;
  /** Buttons below the text. */
  children?: ReactNode;
}

export function StateMessage({ icon, title, hint, children }: StateMessageProps) {
  const { colors, spacing, type } = useTheme();
  return (
    <View style={[styles.message, { padding: spacing.lg, gap: spacing.lg }]}>
      {/* Decorative: the title says the same in words, so screen readers skip it. */}
      <MaterialIcons
        name={icon}
        size={48}
        color={colors.onSurfaceVariant}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      />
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

const styles = StyleSheet.create({
  message: { flex: 1, justifyContent: 'center' },
});
