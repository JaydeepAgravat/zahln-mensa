// "/scan": the camera reads the till's QR code; below it the user can type the order code instead.
// Only reachable when signed in (the guard in app/_layout.tsx). Both ways end on "/pay?order=…".
//
// The typed code is not an afterthought: it is the path for a screen-reader user, for a cheap
// phone whose camera cannot focus on a screen, for dim light and for a denied camera permission.
import {
  CameraView,
  PermissionStatus,
  useCameraPermissions,
  type BarcodeScanningResult,
} from 'expo-camera';
import { useTranslation } from '@mensa/i18n';
import { Button, useTheme } from '@mensa/ui';
import { Stack, useIsFocused, useRouter } from 'expo-router';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  KeyboardAvoidingView,
  Linking,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { mark } from '@/perf/marks';
import { buildPayHref, parseOrderCode } from '@/scan/orderCode';

// How long "This is not a Mensa code" stays after a wrong code. The camera reports the same
// code many times a second; the notice is shown once and not re-rendered for every frame.
const WRONG_CODE_NOTICE_MS = 2500;

// Ties the typed-code field to its visible label for screen readers (see TypedCode).
const TYPED_LABEL_ID = 'typedCodeLabel';

export default function Scan() {
  const { t } = useTranslation();
  const { spacing } = useTheme();
  const router = useRouter();
  const headerHeight = useHeaderHeight();

  // replace, not push: the scan screen leaves the history, so Back on the pay screen goes home
  // instead of to a live camera that would scan the same code again at once.
  function goToPay(orderId: string) {
    // Perf: a valid code, camera or typed (both lock or validate before they call this).
    mark('scan:code', orderId);
    router.replace(buildPayHref(orderId));
  }

  return (
    <SafeAreaView edges={['bottom']} style={styles.screen}>
      {/* The title in the native header, which also has the back button. */}
      <Stack.Screen options={{ title: t('scan.title') }} />
      {/* Shrinks the content by the keyboard's height, so the field stays visible while typing.
          Needed on Android too: the app draws edge to edge (behind the system bars), and then
          Android no longer resizes the window for the keyboard. The offset is the header's
          height, because this view starts below the header, not at the top of the screen. */}
      <KeyboardAvoidingView
        behavior="padding"
        keyboardVerticalOffset={headerHeight}
        style={styles.screen}
      >
        <ScrollView
          contentContainerStyle={{ padding: spacing.lg, gap: spacing.xl }}
          // A tap on Continue while the keyboard is open presses the button (the default would
          // only close the keyboard and swallow the tap).
          keyboardShouldPersistTaps="handled"
        >
          <CameraArea onOrder={goToPay} />
          <TypedCode onOrder={goToPay} />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/** The camera, or why there is none: asking, denied, or it failed to start. */
function CameraArea({ onOrder }: { onOrder: (orderId: string) => void }) {
  const { t } = useTranslation();
  const { colors, spacing, type } = useTheme();
  // false while another screen (pay) is on top, or while this one is being left.
  const isFocused = useIsFocused();
  // null until the first check has answered; then granted / denied / undetermined.
  const [permission, requestPermission, getPermission] = useCameraPermissions();
  const [cameraFailed, setCameraFailed] = useState(false);

  // Ask once, the first time only ("undetermined": never asked). After a "no" we do not pop the
  // dialog again on every visit; the denied state below offers a button instead.
  const status = permission?.status;
  useEffect(() => {
    if (status === PermissionStatus.UNDETERMINED) void requestPermission();
  }, [status, requestPermission]);

  // The user may come back from the system settings with the camera allowed. The hook does not
  // notice that by itself, so read the permission again whenever the app returns to the front.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void getPermission();
    });
    return () => subscription.remove();
  }, [getPermission]);

  if (permission !== null && !permission.granted && status !== PermissionStatus.UNDETERMINED) {
    return (
      <View
        style={[
          styles.card,
          { backgroundColor: colors.surfaceContainer, padding: spacing.lg, gap: spacing.md },
        ]}
      >
        <Text accessibilityRole="header" style={[type.titleMedium, { color: colors.onSurface }]}>
          {t('scan.permission.deniedTitle')}
        </Text>
        <Text style={[type.bodyMedium, { color: colors.onSurfaceVariant }]}>
          {t('scan.permission.deniedBody')}
        </Text>
        {/* canAskAgain is false after "Don't ask again" (Android) and after any "no" on iOS:
            the app can no longer show the dialog, only the system settings can change it. */}
        {permission.canAskAgain ? (
          <Button
            variant="outlined"
            label={t('scan.permission.allow')}
            onPress={() => void requestPermission()}
          />
        ) : (
          <Button
            variant="outlined"
            label={t('scan.permission.openSettings')}
            onPress={() => void Linking.openSettings()}
          />
        )}
      </View>
    );
  }

  if (cameraFailed) {
    return (
      <Text style={[type.bodyLarge, { color: colors.onSurfaceVariant }]}>
        {t('scan.cameraUnavailable')}
      </Text>
    );
  }

  return (
    <View style={{ gap: spacing.md }}>
      {/* Hidden from screen readers: a live picture they cannot use. They go to the field. */}
      <View
        accessible={false}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[styles.viewfinder, { backgroundColor: colors.surfaceContainerHigh }]}
      >
        {/* The camera only exists while this screen is in front: leaving it turns the camera
            off (battery, heat, and cheap phones that allow one camera user at a time). */}
        {permission?.granted && isFocused ? (
          <Scanner onOrder={onOrder} onMountError={() => setCameraFailed(true)} />
        ) : (
          <ActivityIndicator color={colors.primary} />
        )}
      </View>
      <Text style={[type.bodyLarge, styles.centered, { color: colors.onSurface }]}>
        {t('scan.instruction')}
      </Text>
    </View>
  );
}

/**
 * The live camera and the scan-once lock. It is mounted only while the screen is focused, so
 * each visit starts with a fresh, unlocked ref: the lock "resets on focus" by construction.
 */
function Scanner({
  onOrder,
  onMountError,
}: {
  onOrder: (orderId: string) => void;
  onMountError: () => void;
}) {
  const { t } = useTranslation();
  const { colors, spacing, type } = useTheme();
  // A ref, not state: the camera can fire several events before React re-renders, and every
  // one of them would still see the old state. A ref is updated at once, so the second
  // event already sees "locked" and only one navigation happens.
  const lockedRef = useRef(false);
  const [wrongCode, setWrongCode] = useState(false);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Leaving the screen while the notice shows: stop its timer, so it does not set state on a
  // component that is gone.
  useEffect(
    () => () => {
      if (noticeTimerRef.current !== null) clearTimeout(noticeTimerRef.current);
    },
    [],
  );

  function handleScanned({ data }: BarcodeScanningResult) {
    if (lockedRef.current) return;
    const orderId = parseOrderCode(data);
    if (orderId === null) {
      showWrongCodeNotice();
      return;
    }
    lockedRef.current = true;
    onOrder(orderId);
  }

  function showWrongCodeNotice() {
    // Already showing: nothing to do, so a wrong code in view does not re-render 30 times a second.
    if (noticeTimerRef.current !== null) return;
    setWrongCode(true);
    noticeTimerRef.current = setTimeout(() => {
      noticeTimerRef.current = null;
      setWrongCode(false);
    }, WRONG_CODE_NOTICE_MS);
  }

  return (
    <>
      <CameraView
        style={StyleSheet.absoluteFill}
        facing="back"
        // QR only: the till shows nothing else, and fewer formats means less work per frame
        // and no false reads from a barcode on a drink bottle.
        barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
        onBarcodeScanned={handleScanned}
        onMountError={onMountError}
      />
      {/* The aiming square. pointerEvents none: it is drawn over the camera, not a control. */}
      <View pointerEvents="none" style={[styles.aim, { borderColor: colors.primary }]} />
      {wrongCode && (
        <View
          pointerEvents="none"
          style={[
            styles.notice,
            { backgroundColor: colors.errorContainer, padding: spacing.sm, margin: spacing.md },
          ]}
        >
          <Text style={[type.bodyMedium, { color: colors.onErrorContainer }]}>
            {t('scan.notMensaCode')}
          </Text>
        </View>
      )}
    </>
  );
}

/** The typed fallback: a field for the order code (or the whole link) and Continue. */
function TypedCode({ onOrder }: { onOrder: (orderId: string) => void }) {
  const { t } = useTranslation();
  const { colors, spacing, type } = useTheme();
  const [text, setText] = useState('');
  const [invalid, setInvalid] = useState(false);

  function submit() {
    const orderId = parseOrderCode(text);
    if (orderId === null) {
      setInvalid(true);
      return;
    }
    onOrder(orderId);
  }

  return (
    <View style={{ gap: spacing.sm }}>
      {/* nativeID: the field below points at this text as its label (Android). */}
      <Text nativeID={TYPED_LABEL_ID} style={[type.titleMedium, { color: colors.onSurface }]}>
        {t('scan.typed.label')}
      </Text>
      <TextInput
        value={text}
        onChangeText={(value) => {
          setText(value);
          // The old error no longer describes what is in the field.
          setInvalid(false);
        }}
        onSubmitEditing={submit}
        // The visible label above is a separate Text; this gives the field the same name.
        // VoiceOver reads accessibilityLabel. TalkBack does not (on an edit box it reads the
        // placeholder, "ord_…", tried), so on Android the field names its label by id
        // (Android's labelFor).
        accessibilityLabel={t('scan.typed.label')}
        accessibilityLabelledBy={TYPED_LABEL_ID}
        placeholder={t('scan.typed.placeholder')}
        placeholderTextColor={colors.onSurfaceVariant}
        // Codes are lower-case ids: no capital first letter, no autocorrect turning "ord" into
        // "or", no password manager or suggestions.
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        spellCheck={false}
        // The keyboard's enter key says "Go" and submits.
        returnKeyType="go"
        style={[
          styles.input,
          {
            borderColor: invalid ? colors.error : colors.outline,
            color: colors.onSurface,
            paddingHorizontal: spacing.lg,
            fontSize: type.bodyLarge.fontSize,
          },
        ]}
      />
      {invalid && (
        // Read out when it appears (Android live region / iOS alert role), like pick-user's error.
        <Text
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          style={[type.bodyMedium, { color: colors.error }]}
        >
          {t('scan.typed.invalid')}
        </Text>
      )}
      <Button label={t('scan.typed.continue')} onPress={submit} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  card: { borderRadius: 16 },
  centered: { textAlign: 'center' },
  // A square, 75 % of the width, with the camera clipped to its rounded corners.
  viewfinder: {
    width: '75%',
    aspectRatio: 1,
    alignSelf: 'center',
    borderRadius: 24,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  aim: {
    position: 'absolute',
    top: '15%',
    left: '15%',
    right: '15%',
    bottom: '15%',
    borderWidth: 3,
    borderRadius: 16,
  },
  notice: { position: 'absolute', bottom: 0, left: 0, right: 0, borderRadius: 8 },
  // 48 dp: the minimum touch target on Android (iOS asks for 44 pt).
  input: { minHeight: 48, borderWidth: 1, borderRadius: 4 },
});
