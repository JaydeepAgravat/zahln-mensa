// The shared rules, plus the React Hooks rules (and the React Compiler checks that come with
// them in v7), as in the apps: these files are components and hooks.
import base from '@mensa/config/eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import { defineConfig } from 'eslint/config';

export default defineConfig(base, reactHooks.configs.flat['recommended-latest']);
