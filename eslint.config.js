import js from '@eslint/js';
import tsParser from '@typescript-eslint/parser';
import vue from 'eslint-plugin-vue';
import globals from 'globals';

export default [
  js.configs.recommended,
  ...vue.configs['flat/essential'],
  {
    files: ['**/*.{js,cjs,mjs}'],
    languageOptions: { globals: globals.node },
    rules: { 'no-empty': ['error', { allowEmptyCatch: true }] },
  },
  {
    files: ['src/renderer/**/*.{js,vue,ts}', 'tests/desktop/**/*.mjs', 'scripts/legacy/checkWindows.mjs'],
    languageOptions: { globals: globals.browser },
  },
  {
    // File names and XML require filtering actual control characters.
    files: ['src/main/{attachments,catalog,windows,export}/*.js'],
    rules: { 'no-control-regex': 'off' },
  },
  {
    // IPC errors deliberately omit the original cause and local paths.
    files: ['src/main/ipc/registerIpcHandlers.js'],
    rules: { 'preserve-caught-error': 'off' },
  },
  {
    files: ['**/*.ts'],
    languageOptions: { parser: tsParser },
  },
  {
    files: ['**/*.vue'],
    languageOptions: { parserOptions: { parser: tsParser } },
    rules: { 'vue/multi-word-component-names': 'off' },
  },
  {
    files: ['**/*.{ts,vue}'],
    // vue-tsc checks bindings and type declarations, including uses in templates.
    rules: { 'no-undef': 'off', 'no-unused-vars': 'off' },
  },
];
