// The shared rules, plus the React Hooks rules (and the React Compiler checks that come with
// them in v7): hooks only at the top level, complete effect dependencies, no state writes in render.
// .mjs because this package has no "type": "module" (Metro's config stays CommonJS, as Expo documents).
import base from '@mensa/config/eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import { defineConfig } from 'eslint/config';

export default defineConfig(base, reactHooks.configs.flat['recommended-latest']);
