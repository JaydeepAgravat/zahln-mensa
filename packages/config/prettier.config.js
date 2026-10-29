// Shared Prettier options. Indent, line endings and final newline come from the root .editorconfig.

/** @type {import('prettier').Config} */
const config = {
  singleQuote: true,
  semi: true,
  trailingComma: 'all',
  printWidth: 100,
};

export default config;
