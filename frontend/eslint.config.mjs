import js from '@eslint/js';
import globals from 'globals';
export default [
  {ignores: ['dist/', 'node_modules/', 'vendor/', 'public/', 'test-results/']},
  js.configs.recommended,
  {
    files: ['**/*.js', '**/*.mjs', '**/*.cjs'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: {...globals.browser, ...globals.node, __APP_VERSION__: 'readonly'},
    },
    rules: {
      'no-unused-vars': ['error', {args: 'after-used', caughtErrors: 'none'}],
      'no-useless-assignment': 'error',
      'no-empty': ['error', {allowEmptyCatch: true}],
    },
  },
  {files: ['**/*.cjs'], languageOptions: {sourceType: 'commonjs'}},
];
