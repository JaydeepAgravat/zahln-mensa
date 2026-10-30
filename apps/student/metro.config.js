// Metro is React Native's bundler: it turns app/ and src/ (and the workspace packages they
// import) into the one JavaScript bundle the app runs. Expo's default config already knows
// about monorepos: it finds the workspace root and watches it, so edits in packages/tokens
// reach the running app.
const { getDefaultConfig } = require('expo/metro-config');
const { withRozenite } = require('@rozenite/metro');
const { withRozeniteExpoAtlasPlugin } = require('@rozenite/expo-atlas-plugin');

// Rozenite (extra panels in React Native DevTools) is on only when Metro is started with
// WITH_ROZENITE=true, i.e. `pnpm --filter @mensa/student dev:rozenite`. EAS builds never set it,
// so no APK contains Rozenite.
const rozeniteEnabled = process.env.WITH_ROZENITE === 'true';

const config = getDefaultConfig(__dirname);

if (!rozeniteEnabled) {
  // Without the flag, every `@rozenite/*` import in app code resolves to an empty module, so
  // not one line of Rozenite is bundled; src/devtools/useDevtools.ts then picks its no-op.
  const upstream = config.resolver.resolveRequest;
  config.resolver.resolveRequest = (context, moduleName, platform) => {
    if (moduleName.startsWith('@rozenite/')) return { type: 'empty' };
    return upstream
      ? upstream(context, moduleName, platform)
      : context.resolveRequest(context, moduleName, platform);
  };
}

module.exports = withRozenite(
  // The Expo Atlas panel (what is in the bundle, and how big) needs Metro's serializer wrapped.
  rozeniteEnabled ? withRozeniteExpoAtlasPlugin(config) : config,
  { enabled: rozeniteEnabled },
);
