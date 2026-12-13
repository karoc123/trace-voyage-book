import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['**/dist/', '**/node_modules/', 'fixtures/data/', 'books/', '.cache/', 'coverage/'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.node }, ecmaVersion: 2023, sourceType: 'module' },
    rules: {
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      // Kein secure context im LAN-Betrieb (PLAN.md 2.3): IDs über nanoid, keine Clipboard-API.
      'no-restricted-properties': [
        'error',
        { object: 'crypto', property: 'randomUUID', message: 'Ohne HTTPS nicht verfügbar – nanoid verwenden.' },
        { object: 'navigator', property: 'clipboard', message: 'Ohne HTTPS nicht verfügbar.' },
        { object: 'navigator', property: 'serviceWorker', message: 'Kein Service Worker (PLAN.md 2.3).' },
      ],
    },
  },
  {
    files: ['apps/web/**/*.{ts,tsx}', 'packages/render/**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.browser } },
    plugins: { 'react-hooks': reactHooks },
    rules: reactHooks.configs.recommended.rules,
  },
  prettier,
);
