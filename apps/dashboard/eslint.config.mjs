// The shared rules, the React Hooks rules (as in the Expo apps), and the browser's globals
// (window, document, navigator) for the app's source, which runs in a browser.
import base from '@mensa/config/eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import { defineConfig } from 'eslint/config';
import globals from 'globals';

export default defineConfig(base, reactHooks.configs.flat['recommended-latest'], {
  files: ['src/**/*.{ts,tsx}'],
  languageOptions: { globals: globals.browser },
});
