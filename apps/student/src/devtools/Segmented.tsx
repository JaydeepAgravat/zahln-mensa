// A row of buttons of which exactly one is chosen (Material 3 segmented button), for the faults
// screen: off | once | always, and the latency presets. The same look and the same screen-reader
// roles as the LanguageSwitch in @mensa/ui, but for any list of values.
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useTheme } from '@mensa/ui';
import { Pressable, StyleSheet, Text, View } from 'react-native';

export interface SegmentedOption<T> {
  value: T;
  /** The visible label. */
  text: string;
  /** What a screen reader says instead, when the label alone is unclear ("1500 ms"). */
  a11yLabel?: string;
}

interface SegmentedProps<T> {
  /** Names the whole group for screen readers, e.g. "drop: never answers …". */
  label: string;
  options: readonly SegmentedOption<T>[];
  /** The chosen value; a value not in `options` shows nothing as chosen. */
  value: T;
  onChange: (value: T) => void;
}

export function Segmented<T extends string | number>({
  label,
  options,
  value,
  onChange,
}: SegmentedProps<T>) {
  const { colors, spacing, type } = useTheme();
  return (
    // A radio group: screen readers say "<label>, radio group", then
    // "Once, radio button, selected, 2 of 3".
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      style={[styles.group, { borderColor: colors.outline }]}
    >
      {options.map((option, index) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={String(option.value)}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            accessibilityLabel={option.a11yLabel}
            onPress={() => onChange(option.value)}
            style={[
              styles.segment,
              {
                gap: spacing.xs,
                paddingHorizontal: spacing.sm,
                backgroundColor: selected ? colors.secondaryContainer : colors.surface,
              },
              // The thin line between two segments.
              index > 0 && { borderLeftWidth: 1, borderLeftColor: colors.outline },
            ]}
          >
            {/* Chosen is shown by a tick too, not by colour alone. */}
            {selected && (
              <MaterialIcons
                name="check"
                size={18}
                color={colors.onSecondaryContainer}
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
              />
            )}
            <Text
              numberOfLines={1}
              style={[
                type.labelLarge,
                { color: selected ? colors.onSecondaryContainer : colors.onSurface },
              ]}
            >
              {option.text}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  // Pill-shaped outline around all segments; overflow hidden clips the fills to the pill.
  group: { flexDirection: 'row', borderWidth: 1, borderRadius: 24, overflow: 'hidden' },
  // Equal widths (flex: 1), and 48 dp high: the minimum touch target on Android.
  segment: {
    flex: 1,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
