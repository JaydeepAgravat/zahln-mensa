// The shared rules, plus Node's globals for the generator script (it runs in Node, not in an app).
import base from '@mensa/config/eslint';
import { defineConfig } from 'eslint/config';
import globals from 'globals';

export default defineConfig(base, {
  files: ['scripts/**/*.mjs'],
  languageOptions: { globals: globals.node },
});
