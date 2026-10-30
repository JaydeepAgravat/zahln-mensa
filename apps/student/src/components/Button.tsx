// A Material 3 button: "filled" (the main action) or "outlined" (a secondary one).
// 48 dp high (the minimum touch target on Android; iOS asks for 44 pt), pill-shaped.
import { Pressable, StyleSheet, Text } from 'react-native';
import { useTheme } from '@/theme';

interface ButtonProps {
  label: string;
  onPress: () => void;
  variant?: 'filled' | 'outlined';
  disabled?: boolean;
}

export function Button({ label, onPress, variant = 'filled', disabled = false }: ButtonProps) {
  const { colors, spacing, type } = useTheme();
  const filled = variant === 'filled';
  return (
    <Pressable
      accessibilityRole="button"
      // Screen readers say "dimmed" / "disabled" too, not only the look.
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        { paddingHorizontal: spacing.xl },
        filled
          ? { backgroundColor: colors.primary }
          : { borderWidth: 1, borderColor: colors.outline },
        // M3 shows disabled content at 38 %; a light press feedback that works on both platforms.
        disabled ? { opacity: 0.38 } : pressed && { opacity: 0.88 },
      ]}
    >
      <Text style={[type.labelLarge, { color: filled ? colors.onPrimary : colors.primary }]}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'stretch',
  },
});
