// Metro is React Native's bundler: it turns app/ and src/ (and the workspace packages they
// import) into the one JavaScript bundle the app runs, for Android, iOS and, here, the web.
// Expo's default config already knows about monorepos: it finds the workspace root and
// watches it, so edits in packages/ui reach the running app.
const { getDefaultConfig } = require('expo/metro-config');
const { withRozenite } = require('@rozenite/metro');
const { withRozeniteExpoAtlasPlugin } = require('@rozenite/expo-atlas-plugin');

// Rozenite (extra panels in React Native DevTools) is on only when Metro is started with
// WITH_ROZENITE=true, i.e. `pnpm --filter @mensa/till dev:rozenite`. EAS builds and
// `expo export` never set it, so no app build and no web build contains Rozenite.
const rozeniteEnabled = process.env.WITH_ROZENITE === 'true';

const config = getDefaultConfig(__dirname);

// Every `@rozenite/*` import in app code resolves to an empty module when the flag is off, and
// ALWAYS for the web bundle: the panels live in React Native DevTools, which a browser tab is not
// connected to, so on the web they could only add weight (and native-only imports). One Metro
// serves all three platforms, so the decision is made per request from `platform`.
// src/devtools/useDevtools.ts then picks its no-op.
const upstream = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName.startsWith('@rozenite/') && (!rozeniteEnabled || platform === 'web')) {
    return { type: 'empty' };
  }
  return upstream
    ? upstream(context, moduleName, platform)
    : context.resolveRequest(context, moduleName, platform);
};

module.exports = withRozenite(
  // The Expo Atlas panel (what is in the bundle, and how big) needs Metro's serializer wrapped.
  rozeniteEnabled ? withRozeniteExpoAtlasPlugin(config) : config,
  { enabled: rozeniteEnabled },
);
