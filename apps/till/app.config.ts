// The till's Expo config, in TypeScript so a typo in a key is a compile error (it replaces app.json).
// `expo prebuild` / `expo run:android` / `expo run:ios` turn it into the native projects, EAS
// Build reads it in the cloud, and `expo start --web` reads the `web` block. Nothing here is
// secret: it ships inside the app and the web bundle.
import type { ExpoConfig } from 'expo/config';

// light.primary and light.surface from @mensa/tokens. Copied, not imported: this file is read by
// Expo's config loader in Node, which does not compile our TypeScript workspace packages.
const PRIMARY = '#0856CF';
const SURFACE = '#FEFBFF';

const config: ExpoConfig = {
  // The name under the launcher icon. German, because the cashiers work in a German mensa and
  // the launcher label cannot follow the in-app language switch; inside, the heading is translated.
  name: 'Mensa Kasse',
  slug: 'zahln-mensa-till',
  // Its own scheme, so a student's zahln:// QR link can never open the till by mistake.
  scheme: 'zahln-till',
  // Shown to cashiers and sent as X-App-Version on every API call. Bump it for every release.
  version: '1.0.0',
  // Over-the-air updates only reach builds with the same app version, so an update can never
  // run JavaScript against native code it was not built with.
  runtimeVersion: { policy: 'appVersion' },
  // Landscape only: the till is a tablet lying on the counter, with the menu and the basket side
  // by side and the QR code large enough to scan from a phone. Turning the tablet must not flip
  // the layout into a narrow column halfway through an order. Prebuild writes
  // android:screenOrientation="landscape" on the activity in AndroidManifest.xml, and on iOS
  // lists only the two landscape orientations in Info.plist. A browser tab cannot be locked;
  // there the layout follows the window.
  orientation: 'landscape',
  // Light theme only (decided 29 Oct): neither Android nor iOS switches the app to dark mode.
  userInterfaceStyle: 'light',
  icon: './assets/icon.png',
  ios: {
    bundleIdentifier: 'com.jaydeepagravat.mensa.till',
    // iPad: the till is the tablet app (it still installs on an iPhone, in landscape).
    supportsTablet: true,
    // Without this, iPadOS ignores `orientation`: an app that allows Split View and Slide Over
    // must support all four orientations, so prebuild lists all four for iPad (tried: the till
    // opened in portrait). Full screen gives up iPad multitasking, which a till never needs, and
    // lets the landscape-only list apply on the iPad too.
    requireFullScreen: true,
  },
  android: {
    package: 'com.jaydeepagravat.mensa.till',
    // Android's integer build number: every uploaded build must carry a higher one than the
    // last (the store refuses a repeat; a phone will not install a lower one over a higher
    // one). 1 was the preview builds of 30 and 31 Oct; 2 is the 1.0.0 release build of 1 Nov.
    // The marketing `version` above stays 1.0.0 (the same code, finished).
    versionCode: 2,
    // No Android cloud backup: the cashier's session and, from S3, pending order and refund
    // intents must not be restored onto another tablet, where they would belong to no one.
    allowBackup: false,
    adaptiveIcon: {
      foregroundImage: './assets/adaptive-icon.png',
      backgroundColor: PRIMARY,
    },
  },
  web: {
    // Metro bundles the web build too (one bundler for all three targets).
    bundler: 'metro',
    // One index.html for every URL; Expo Router picks the screen in the browser. No page is
    // rendered ahead of time on a server, which the till does not need: it is behind a login,
    // nothing about it must be found by search engines, and the API is called from the browser.
    output: 'single',
    favicon: './assets/favicon.png',
  },
  plugins: [
    // Generates the deep-link intent filter for `scheme` and wires the file routes.
    'expo-router',
    // Builds our own development client (Expo Go cannot load MMKV).
    'expo-dev-client',
    [
      'expo-splash-screen',
      { image: './assets/splash-icon.png', imageWidth: 160, backgroundColor: SURFACE },
    ],
  ],
  // Read at runtime through expo-constants (src/config.ts). Neither value is a secret (see the
  // student's app.config.ts).
  extra: {
    apiBaseUrl: process.env.EXPO_PUBLIC_API_URL ?? 'https://dev.zahln.de',
    candidateId: 'c_d5dd98b5da',
    // Links this app to its own EAS project under the jaydeepagravat account (created by
    // `eas init` on 31 Oct; it cannot write a TypeScript config, so the id is pasted here).
    // EAS Build finds the project by this id; it is not a secret.
    eas: { projectId: '887e1b71-9e77-429a-9633-d6835883a85a' },
  },
  experiments: {
    // Expo Router generates types for every route, so a wrong href fails to compile.
    typedRoutes: true,
  },
};

export default config;
