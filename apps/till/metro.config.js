// Metro is React Native's bundler: it turns app/ and src/ (and the workspace packages they
// import) into the one JavaScript bundle the app runs, for Android, iOS and, here, the web.
// Expo's default config already knows about monorepos: it finds the workspace root and
// watches it, so edits in packages/ui reach the running app.
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

module.exports = config;
