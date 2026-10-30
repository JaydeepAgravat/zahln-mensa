// Shared ESLint flat config. Apps and packages re-export it from their own eslint.config.js
// and append app-specific entries (React, React Native, import boundaries) after it.
import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default defineConfig(
  // Generated or third-party folders: never lint them.
  globalIgnores([
    '**/node_modules/',
    '**/dist/',
    '**/.expo/',
    '**/.turbo/',
    '**/android/',
    '**/ios/',
    '**/coverage/',
  ]),

  // ESLint's own recommended rules (no-undef, no-unreachable, ...).
  js.configs.recommended,

  // typescript-eslint rules, including the ones that need type information.
  tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        // Find the nearest tsconfig.json for each file automatically, like an editor does.
        projectService: true,
      },
    },
  },

  // Tool config files (babel, metro, vite, eslint) run in Node, so Node globals like `process` exist there.
  {
    files: ['**/*.config.{js,cjs,mjs}'],
    languageOptions: { globals: globals.node },
  },

  {
    rules: {
      // A promise nobody awaits or catches fails silently, e.g. a payment POST whose error is never shown.
      '@typescript-eslint/no-floating-promises': 'error',
      // A switch over a union (payment states) must handle every member, so adding a state breaks the build.
      '@typescript-eslint/switch-exhaustiveness-check': 'error',
      // Type-only imports must say `import type`, so bundlers can drop them safely (pairs with verbatimModuleSyntax).
      '@typescript-eslint/consistent-type-imports': 'error',
      // Leftover console.log leaks data into device logs; warn and error stay allowed for real problems.
      'no-console': ['warn', { allow: ['warn', 'error'] }],
      // `==` coerces types (0 == '' is true); amounts and status codes must compare exactly.
      eqeqeq: ['error', 'always'],
    },
  },

  // After the rules above, so it can switch the type-aware ones off again for this one file.
  // metro.config.js is CommonJS that Metro loads in Node with require(), and the apps have no
  // Node types, so type-aware rules would only see `any`. Lint it with the plain rules instead.
  {
    files: ['**/metro.config.js'],
    extends: [tseslint.configs.disableTypeChecked],
    languageOptions: { sourceType: 'commonjs' },
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },

  // Last: switches off every stylistic rule that would fight with Prettier.
  prettier,
);
