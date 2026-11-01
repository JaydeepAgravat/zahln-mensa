// The app's Expo config, in TypeScript so a typo in a key is a compile error (it replaces app.json).
// `expo prebuild` / `expo run:android` turn it into the native android/ project, and EAS Build
// reads it in the cloud. Nothing here is secret: it ships inside the APK.
import type { ExpoConfig } from 'expo/config';

// light.primary and light.surface from @mensa/tokens. Copied, not imported: this file is read by
// Expo's config loader in Node, which does not compile our TypeScript workspace packages.
const PRIMARY = '#0856CF';
const SURFACE = '#FEFBFF';

const config: ExpoConfig = {
  name: 'Mensa',
  slug: 'zahln-mensa-student',
  // Deep links open the app: the till's QR code holds zahln://pay?order=<id>. Prebuild turns it
  // into an Android intent filter and an iOS CFBundleURLTypes entry.
  scheme: 'zahln',
  // Shown to users and sent as X-App-Version on every API call (the pay POST answers 426 below
  // the server's minimum). Bump it for every release.
  version: '1.0.0',
  // Over-the-air updates only reach builds with the same app version, so an update can never
  // run JavaScript against native code it was not built with.
  runtimeVersion: { policy: 'appVersion' },
  orientation: 'portrait',
  // Light theme only (decided 29 Oct): neither Android nor iOS switches the app to dark mode
  // (Android: no night resources; iOS: UIUserInterfaceStyle = Light in Info.plist).
  userInterfaceStyle: 'light',
  icon: './assets/icon.png',
  ios: {
    bundleIdentifier: 'com.jaydeepagravat.mensa.student',
    // iPhone only: the student app is a phone app; the till is the tablet app.
    supportsTablet: false,
  },
  android: {
    package: 'com.jaydeepagravat.mensa.student',
    // Android's integer build number: every uploaded build must carry a higher one than the
    // last (the store refuses a repeat; a phone will not install a lower one over a higher
    // one). 1 was the preview builds of 30 and 31 Oct; 2 is the 1.0.0 release build of 1 Nov.
    // The marketing `version` above stays 1.0.0 (the same code, finished).
    versionCode: 2,
    // No Android cloud backup: the app stores a session and payment intents that must not be
    // restored onto another device.
    allowBackup: false,
    adaptiveIcon: {
      foregroundImage: './assets/adaptive-icon.png',
      backgroundColor: PRIMARY,
    },
  },
  plugins: [
    // Generates the deep-link intent filter for `scheme` and wires the file routes.
    'expo-router',
    // Builds our own development client (Expo Go cannot load our native modules later).
    'expo-dev-client',
    [
      // The QR scanner. On iOS it writes NSCameraUsageDescription (the sentence in the system's
      // "allow camera?" dialog; without it iOS kills the app when the camera is asked for). On
      // Android it adds the CAMERA permission to AndroidManifest.xml.
      'expo-camera',
      {
        cameraPermission: "Allow $(PRODUCT_NAME) to use the camera to scan the till's QR code.",
        // We never record video, so no microphone: `false` leaves the iOS microphone text out and
        // `recordAudioAndroid: false` leaves RECORD_AUDIO out (both are added by default).
        microphonePermission: false,
        recordAudioAndroid: false,
      },
    ],
    [
      // The confirm step before paying. On iOS it writes NSFaceIDUsageDescription (without it
      // iOS refuses Face ID and the prompt falls back to the passcode); on Android it adds the
      // USE_BIOMETRIC permission. No other native module of F6 needs a config plugin: MMKV,
      // expo-crypto and expo-haptics are linked by autolinking alone.
      'expo-local-authentication',
      { faceIDPermission: 'Allow $(PRODUCT_NAME) to use Face ID to confirm payments.' },
    ],
    [
      'expo-splash-screen',
      { image: './assets/splash-icon.png', imageWidth: 160, backgroundColor: SURFACE },
    ],
  ],
  // Read at runtime through expo-constants (src/config.ts). Neither value is a secret: the
  // candidate id is sent in a header on every request and ships inside the APK anyway; it only
  // tells ZAHLN's server which sandbox (ours) a request belongs to. EXPO_PUBLIC_API_URL, when set
  // in the shell that starts Metro, points the app at another server (e.g. a local mock).
  extra: {
    apiBaseUrl: process.env.EXPO_PUBLIC_API_URL ?? 'https://dev.zahln.de',
    candidateId: 'c_d5dd98b5da',
    // Links this app to the EAS project under the jaydeepagravat account (created by `eas init`).
    // EAS Build and the dashboard at expo.dev find the project by this id; it is not a secret.
    eas: { projectId: '8c1def41-2db7-407e-ba72-b36c19c774a9' },
  },
  experiments: {
    // Expo Router generates types for every route, so <Link href="/histroy"> fails to compile.
    typedRoutes: true,
  },
};

export default config;
