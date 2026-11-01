// "/faults": the dev fault switch while the app runs (dev builds only). The tester picks which
// requests to break, a wait before each one, and how often each fault fires; the change applies
// to the next request, against the live server, with the app's own production code. The line
// at the bottom is the same choice as text, for the journal or for EXPO_PUBLIC_FAULTS.
// "Pretend" holds the whole-app switches: the app version we send, and what GET /config says
// (the kill switch and the minimum version). They ignore the target.
//
// Dev only, twice:
// - app/_layout.tsx declares this route only when __DEV__, inside the signed-in guard;
// - this component renders a redirect home when !__DEV__.
// The second is needed because Expo Router builds its routes from the FILES in app/: the file
// is in every bundle, and a route the layout does not declare is still added to the stack, so
// a release build could open it through the deep link zahln://faults. The redirect closes that.
import { configQuery } from '@mensa/api';
import {
  FAULT_TARGETS,
  FIRE_NAMES,
  FIRES,
  TARGET_REQUESTS,
  type Fire,
  type FireName,
} from '@mensa/api/faults';
import { useTranslation } from '@mensa/i18n';
import { Button, useTheme } from '@mensa/ui';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useQueryClient } from '@tanstack/react-query';
import { Redirect, Stack } from 'expo-router';
import type { ReactNode } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api } from '@/api';
import { config } from '@/config';
import { faultStore } from '@/devtools/faults';
import type { FaultChange } from '@/devtools/faultStore';
import { Segmented, type SegmentedOption } from '@/devtools/Segmented';
import { useFaults } from '@/devtools/useFaults';

/** The wait presets: none, a slow network, the "taking longer" phase, past most time limits. */
const LATENCIES = [0, 1500, 5000, 15000] as const;

/** Below the server's minAppVersion (1.0.0 on 1 Nov): the real server answers 426 to a payment. */
const OLD_VERSION = '0.9.0';
/** Above any version we will ship: every build of this app counts as too old. */
const FUTURE_VERSION = '99.0.0';

/**
 * The "Config: payments" row. `on` (paymentsEnabled=true, only from EXPO_PUBLIC_FAULTS) has no
 * button, so then neither button shows as chosen instead of one of them lying.
 */
type PaymentsChoice = 'server' | 'paused' | 'on';

export default function FaultsRoute() {
  // No hooks above this line, so the early return keeps the Rules of Hooks.
  if (!__DEV__) return <Redirect href="/" />;
  return <FaultsScreen />;
}

function FaultsScreen() {
  const { t } = useTranslation();
  const { colors, spacing, type } = useTheme();
  const { settings, target, spec } = useFaults();
  const queryClient = useQueryClient();

  /**
   * The screens keep GET /config for 60 s (staleTime). After a config switch changes, the
   * cached answer is marked old: home (still mounted under this screen) reads it again at once,
   * and so does the next pay screen, instead of showing the old answer for up to a minute.
   */
  function rereadConfig() {
    void queryClient.invalidateQueries({ queryKey: configQuery(api).queryKey });
  }

  function setConfigSwitch(change: Pick<FaultChange, 'paymentsEnabled' | 'minAppVersion'>) {
    faultStore.set(change);
    rereadConfig();
  }

  const payments: PaymentsChoice =
    settings.paymentsEnabled === null ? 'server' : settings.paymentsEnabled ? 'on' : 'paused';

  return (
    <SafeAreaView edges={['bottom']} style={styles.screen}>
      <Stack.Screen options={{ title: t('dev.faults.title') }} />
      <ScrollView contentContainerStyle={{ padding: spacing.lg, gap: spacing.xl }}>
        <Text style={[type.bodyLarge, { color: colors.onSurfaceVariant }]}>
          {t('dev.faults.intro')}
        </Text>

        <Section title={t('dev.faults.targetTitle')}>
          <View accessibilityRole="radiogroup" accessibilityLabel={t('dev.faults.targetTitle')}>
            {FAULT_TARGETS.map((value) => (
              <ChoiceRow
                key={value}
                title={t(`dev.faults.target.${value}`)}
                detail={TARGET_REQUESTS[value]}
                selected={value === target}
                onPress={() => faultStore.set({ target: value })}
              />
            ))}
          </View>
        </Section>

        <Section title={t('dev.faults.latencyTitle')}>
          <Segmented
            label={t('dev.faults.latencyTitle')}
            options={LATENCIES.map((ms) => ({
              value: ms,
              text: t('dev.faults.latency', { ms }),
              a11yLabel: t('dev.faults.latencyA11y', { ms }),
            }))}
            value={settings.latencyMs}
            onChange={(latencyMs) => faultStore.set({ latencyMs })}
          />
        </Section>

        <Section title={t('dev.faults.faultsTitle')}>
          {FIRE_NAMES.map((name) => {
            const meaning = t(`dev.faults.meaning.${name}`);
            return (
              <View key={name} style={{ gap: spacing.sm }}>
                {/* The name as in the spec and the code, so it is the same in both languages. */}
                <Text style={[type.titleMedium, styles.mono, { color: colors.onSurface }]}>
                  {name}
                </Text>
                <Text style={[type.bodyMedium, { color: colors.onSurfaceVariant }]}>{meaning}</Text>
                <Segmented
                  label={t('dev.faults.faultA11y', { name, meaning })}
                  options={FIRES.map((fire) => ({
                    value: fire,
                    text: t(`dev.faults.fire.${fire}`),
                  }))}
                  value={settings[name]}
                  onChange={(fire) => setFire(name, fire)}
                />
              </View>
            );
          })}
        </Section>

        <Section title={t('dev.faults.pretendTitle')}>
          <Text style={[type.bodyMedium, { color: colors.onSurfaceVariant }]}>
            {t('dev.faults.pretendIntro')}
          </Text>
          <PretendRow
            name="appVersion"
            options={[
              { value: '', text: t('dev.faults.pretend.real', { version: config.appVersion }) },
              { value: OLD_VERSION, text: OLD_VERSION },
            ]}
            value={settings.appVersion}
            onChange={(appVersion) => faultStore.set({ appVersion })}
          />
          <PretendRow<PaymentsChoice>
            name="paymentsEnabled"
            options={[
              { value: 'server', text: t('dev.faults.pretend.server') },
              { value: 'paused', text: t('dev.faults.pretend.paused') },
            ]}
            value={payments}
            onChange={(choice) =>
              setConfigSwitch({ paymentsEnabled: choice === 'paused' ? false : null })
            }
          />
          <PretendRow
            name="minAppVersion"
            options={[
              { value: '', text: t('dev.faults.pretend.server') },
              { value: FUTURE_VERSION, text: FUTURE_VERSION },
            ]}
            value={settings.minAppVersion}
            onChange={(minAppVersion) => setConfigSwitch({ minAppVersion })}
          />
        </Section>

        <Button
          variant="outlined"
          label={t('dev.faults.reset')}
          onPress={() => {
            faultStore.reset();
            // The pretend switches are off too: a pretended /config must not stay cached.
            rereadConfig();
          }}
        />

        <Section title={t('dev.faults.summaryTitle')}>
          {/* selectable: a long press copies it. */}
          <Text
            selectable
            style={[
              type.bodyMedium,
              styles.mono,
              {
                color: colors.onSurface,
                backgroundColor: colors.surfaceContainer,
                padding: spacing.md,
              },
            ]}
          >
            {spec}
          </Text>
        </Section>
      </ScrollView>
    </SafeAreaView>
  );
}

/**
 * One fault switch. `{ [name]: fire }` has a computed key, which TypeScript types as "any
 * string"; the annotation tells it the key is one of the six fault names.
 */
function setFire(name: FireName, fire: Fire): void {
  const change: Partial<Record<FireName, Fire>> = { [name]: fire };
  faultStore.set(change);
}

/**
 * One whole-app switch: its name, what it does, and its choices. A version number is the same
 * in both languages, so those choices are not translated.
 */
function PretendRow<T extends string>({
  name,
  options,
  value,
  onChange,
}: {
  name: 'appVersion' | 'paymentsEnabled' | 'minAppVersion';
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
}) {
  const { t } = useTranslation();
  const { colors, spacing, type } = useTheme();
  const title = t(`dev.faults.pretend.${name}.title`);
  const meaning = t(`dev.faults.pretend.${name}.meaning`);
  return (
    <View style={{ gap: spacing.sm }}>
      <Text style={[type.titleMedium, { color: colors.onSurface }]}>{title}</Text>
      <Text style={[type.bodyMedium, { color: colors.onSurfaceVariant }]}>{meaning}</Text>
      <Segmented
        label={t('dev.faults.faultA11y', { name: title, meaning })}
        options={options}
        value={value}
        onChange={onChange}
      />
    </View>
  );
}

/** A titled part of the screen; the title is a heading for screen-reader navigation. */
function Section({ title, children }: { title: string; children: ReactNode }) {
  const { colors, spacing, type } = useTheme();
  return (
    <View style={{ gap: spacing.md }}>
      <Text accessibilityRole="header" style={[type.titleLarge, { color: colors.onSurface }]}>
        {title}
      </Text>
      {children}
    </View>
  );
}

/** One radio row of the target list: its name, and the request it names in plain HTTP. */
function ChoiceRow({
  title,
  detail,
  selected,
  onPress,
}: {
  title: string;
  detail: string;
  selected: boolean;
  onPress: () => void;
}) {
  const { colors, spacing, type } = useTheme();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[
        styles.row,
        {
          gap: spacing.md,
          paddingHorizontal: spacing.md,
          backgroundColor: selected ? colors.secondaryContainer : colors.surface,
        },
      ]}
    >
      {/* The radio circle, filled when chosen: not colour alone. */}
      <MaterialIcons
        name={selected ? 'radio-button-checked' : 'radio-button-unchecked'}
        size={24}
        color={selected ? colors.onSecondaryContainer : colors.onSurfaceVariant}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      />
      <View style={styles.rowText}>
        <Text style={[type.labelLarge, { color: colors.onSurface }]}>{title}</Text>
        <Text style={[type.bodyMedium, styles.mono, { color: colors.onSurfaceVariant }]}>
          {detail}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  // The platform's own fixed-width font: requests and spec text line up as in a terminal.
  mono: { fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }) },
  // 56 dp: two lines of text inside, above the 48 dp minimum touch target.
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', borderRadius: 12 },
  rowText: { flex: 1, paddingVertical: 8 },
});
