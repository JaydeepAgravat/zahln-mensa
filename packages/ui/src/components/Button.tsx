// A Material 3 button: "filled" (the main action) or "outlined" (a secondary one).
// At least 48 dp high (the minimum touch target on Android; iOS asks for 44 pt), pill-shaped.
// minHeight, not height: with large text the label wraps onto a second line and the button grows.
import { Pressable, StyleSheet, Text } from 'react-native';
import { useTheme } from '../theme';

interface ButtonProps {
  label: string;
  onPress: () => void;
  variant?: 'filled' | 'outlined';
  disabled?: boolean;
  /** Work started by this button is running (e.g. signing in): screen readers say "busy". */
  busy?: boolean;
  /** What happens on a tap, when the label alone does not say it ("Asks for your fingerprint …"). */
  hint?: string;
  /**
   * 56 dp instead of 48: the one action a screen exists for, tapped many times an hour (the
   * till's "Next order"). A bigger target is faster to hit without looking.
   */
  large?: boolean;
}

export function Button({
  label,
  onPress,
  variant = 'filled',
  disabled = false,
  busy = false,
  hint,
  large = false,
}: ButtonProps) {
  const { colors, spacing, type } = useTheme();
  const filled = variant === 'filled';
  return (
    <Pressable
      accessibilityRole="button"
      // Screen readers say "dimmed" / "disabled" (and "busy") too, not only the look.
      accessibilityState={{ disabled, busy }}
      accessibilityHint={hint}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        large && styles.large,
        // Vertical padding only matters once the label wraps: one line is 20 + 2 × 8 = 36 dp,
        // still inside the 48 dp minimum, so normal-size buttons look exactly as before.
        { paddingHorizontal: spacing.xl, paddingVertical: spacing.sm },
        filled
          ? { backgroundColor: colors.primary }
          : { borderWidth: 1, borderColor: colors.outline },
        // M3 shows disabled content at 38 %; a light press feedback that works on both platforms.
        disabled ? { opacity: 0.38 } : pressed && { opacity: 0.88 },
      ]}
    >
      <Text
        style={[
          type.labelLarge,
          styles.label,
          { color: filled ? colors.onPrimary : colors.primary },
        ]}
      >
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
  large: { minHeight: 56, borderRadius: 28 },
  // A wrapped label stays centred under itself.
  label: { textAlign: 'center' },
});
