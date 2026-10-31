// A small rounded label for a status: icon + word + colour, never colour alone (design system
// rule), so it still reads for colour-blind users and in greyscale.
//
// <StatusChip status={orderStatus.expired} /> takes one of the status styles from
// @mensa/tokens (tone, icon, translation key), so every screen shows "Expired" the same way.
// <Chip> is the same look with any text, for things that are not a status (the countdown).
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useTranslation } from '@mensa/i18n';
import {
  toneRoles,
  type checkingPhase,
  type orderStatus,
  type paymentStatus,
  type refundStatus,
  type StatusTone,
} from '@mensa/tokens';
import type { ComponentProps } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme';

/** Any MaterialIcons glyph name; TypeScript rejects a misspelt one. */
type IconName = ComponentProps<typeof MaterialIcons>['name'];

// The status styles exactly as @mensa/tokens declares them (`as const`), so `labelKey` is a
// literal like 'status.order.expired', which the typed t() accepts. A plain `string` key
// would not compile, and a missing translation could not slip through.
type Styles<T> = T[keyof T];
export type KnownStatus =
  | Styles<typeof orderStatus>
  | Styles<typeof paymentStatus>
  | Styles<typeof refundStatus>
  | Styles<typeof checkingPhase>;

interface ChipProps {
  tone: StatusTone;
  icon: IconName;
  label: string;
  /** What a screen reader says, when the visible label alone is unclear or too busy ("4:59"). */
  accessibilityLabel?: string;
}

/** The chip itself: a pill with an icon and a label in one of the four status tones. */
export function Chip({ tone, icon, label, accessibilityLabel }: ChipProps) {
  const { colors, spacing, type } = useTheme();
  const roles = toneRoles[tone];
  const foreground = colors[roles.onContainer];
  return (
    <View
      // One element for screen readers ("Expired"), not an icon and a text read separately.
      // Role "text": it is information, not a control (nothing happens on a double tap).
      accessible
      accessibilityRole="text"
      accessibilityLabel={accessibilityLabel ?? label}
      style={[
        styles.chip,
        {
          backgroundColor: colors[roles.container],
          gap: spacing.xs,
          paddingHorizontal: spacing.md,
        },
      ]}
    >
      {/* Decorative: the word next to it says the same. */}
      <MaterialIcons
        name={icon}
        size={18}
        color={foreground}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      />
      {/* Hidden: the chip's own label above is what is read. Without this, TalkBack also read
          the countdown's visible text ("4:56 left") every second while the chip had focus.
          flexShrink: with large text a long word wraps inside the chip instead of running past
          the edge of the screen. */}
      <Text
        accessibilityElementsHidden
        importantForAccessibility="no"
        style={[type.labelLarge, styles.label, { color: foreground }]}
      >
        {label}
      </Text>
    </View>
  );
}

/** A status from @mensa/tokens, translated. */
export function StatusChip({ status }: { status: KnownStatus }) {
  const { t } = useTranslation();
  return <Chip tone={status.tone} icon={status.icon} label={t(status.labelKey)} />;
}

const styles = StyleSheet.create({
  // 32 dp high like an M3 assist chip; alignSelf so it hugs its text instead of stretching.
  chip: {
    minHeight: 32,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
  },
  label: { flexShrink: 1 },
});
