// Two buttons, "Deutsch | English", that switch the app language at once (Material 3
// segmented button). Lives on the home screen for now; moves to settings in a later task.
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { languages, useTranslation, type Language } from '@mensa/i18n';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { keyValueStorage } from '@/storage/appStorage';
import { saveLanguage } from '@/storage/language';
import { useTheme } from '@/theme';

export function LanguageSwitch() {
  // useTranslation re-renders this component when the language changes, so `selected` updates.
  const { t, i18n } = useTranslation();
  const { colors, spacing, type } = useTheme();

  function choose(language: Language) {
    // Every useTranslation() in the app re-renders with the new texts. Saved, so the next
    // start uses it too (applied in app/_layout.tsx once the storage is open).
    void i18n.changeLanguage(language);
    saveLanguage(keyValueStorage(), language);
  }

  return (
    // A radio group: screen readers say "Language, radio group" and then
    // "Deutsch, radio button, selected, 1 of 2".
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={t('language.switch')}
      style={[styles.group, { borderColor: colors.outline }]}
    >
      {languages.map((language, index) => {
        const selected = i18n.language === language;
        return (
          <Pressable
            key={language}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            onPress={() => choose(language)}
            style={[
              styles.segment,
              {
                gap: spacing.sm,
                paddingHorizontal: spacing.lg,
                backgroundColor: selected ? colors.secondaryContainer : colors.surface,
              },
              // The thin line between the two halves.
              index > 0 && { borderLeftWidth: 1, borderLeftColor: colors.outline },
            ]}
          >
            {/* Selected is shown by a tick too, not by colour alone (M3 segmented button). */}
            {selected && (
              <MaterialIcons
                name="check"
                size={18}
                color={colors.onSecondaryContainer}
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
              />
            )}
            {/* Each language is written in its own language, so a user can always find theirs. */}
            <Text
              style={[
                type.labelLarge,
                { color: selected ? colors.onSecondaryContainer : colors.onSurface },
              ]}
            >
              {t(`language.${language}`)}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  // Pill-shaped outline around both buttons; overflow hidden clips the fills to the pill.
  group: { flexDirection: 'row', borderWidth: 1, borderRadius: 24, overflow: 'hidden' },
  // 48 dp high: the minimum touch target on Android (iOS asks for 44 pt). The fixed minimum
  // width keeps both halves the same size, so the pill does not jump when the tick moves.
  segment: {
    minHeight: 48,
    minWidth: 128,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
