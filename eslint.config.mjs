// The code checker for the whole repo: server (backend), admin panel (admin) and app (mobile).
// Run it from the repo root: `npm ci && npm run lint`. CI runs it on every push (.github/workflows/checks.yml).
// Errors fail the check; warnings are shown but don't.
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/.wrangler/**',
      '**/.expo/**',
      '**/web-build/**',
      '.e2e/**', // the click-through tests' local web build
      'mobile/android/**',
      'mobile/ios/**',
      'website/**', // plain static pages, built by website/build.mjs
      'brand/**',
      'backend/scripts/demo-seed.sql',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      // Unused things are allowed when their name starts with _ (for example a parameter a callback has to take).
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none', ignoreRestSiblings: true }],
      // `any` is sometimes the honest type for data from outside (JSON, Stripe): shown, not failed.
      '@typescript-eslint/no-explicit-any': 'warn',
      // An empty catch is how this code says "ignore this failure on purpose".
      'no-empty': ['error', { allowEmptyCatch: true }],
    },
  },
  // Server: Cloudflare Workers (web APIs, no DOM).
  {
    files: ['backend/src/**/*.ts'],
    languageOptions: { globals: { ...globals.serviceworker } },
  },
  // Test and build scripts run in Node.
  {
    files: ['**/scripts/**/*.{js,mjs,cjs,ts}', '**/*.config.{js,mjs,cjs,ts}'],
    languageOptions: { globals: { ...globals.node } },
  },
  // The click-through test runs in Node and sends small functions into the browser page.
  {
    files: ['e2e/**/*.{js,mjs}'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  // Admin panel and app: React. Only the two classic hook rules (the newer compiler rules would flag working code).
  {
    files: ['admin/src/**/*.{ts,tsx}', 'mobile/src/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    languageOptions: { globals: { ...globals.browser } },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
    },
  },
  // The app also runs some code in Node (Expo config) and uses require() for images.
  {
    files: ['mobile/*.{js,cjs}', 'mobile/plugins/**/*.{js,cjs}'],
    languageOptions: { globals: { ...globals.node }, sourceType: 'commonjs' },
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
);
