// ESLint flat config (FE-21.1 / DEF-009).
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FlatCompat } from '@eslint/eslintrc';

const compat = new FlatCompat({ baseDirectory: dirname(fileURLToPath(import.meta.url)) });

const MOCK_IMPORTS = {
  group: ['@/lib/api/mock', '@/lib/api/mock/*', '**/api/mock', '**/api/mock/*'],
  message: 'Mock services and demo tools are mock-mode only. Use api() / loadDevTools() from @/lib/api (FE-03.1, DEF-021).',
};
const DEV_TOOL_IMPORTS = {
  group: ['@playwright/*', 'playwright', 'playwright/*', 'lighthouse', 'lighthouse/*', 'vitest', 'vitest/*', 'fake-indexeddb', 'fake-indexeddb/*'],
  message: 'Development and test tooling must never be imported by app code (it would enter the production bundle).',
};

const config = [
  { ignores: ['node_modules/**', '.next/**', 'out/**', 'out-demo/**', 'docs/**', 'test-results/**', 'playwright-report/**', 'next-env.d.ts'] },
  ...compat.extends('next/core-web-vitals', 'next/typescript'),
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', destructuredArrayIgnorePattern: '^_' }],
    },
  },
  {
    // App code: no mock imports, no dev tooling.
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/lib/api/**'],
    rules: { 'no-restricted-imports': ['error', { patterns: [MOCK_IMPORTS, DEV_TOOL_IMPORTS] }] },
  },
  {
    // The API layer may load the mock (dynamically, build-time gated) but never dev tooling.
    files: ['src/lib/api/**/*.{ts,tsx}'],
    rules: { 'no-restricted-imports': ['error', { patterns: [DEV_TOOL_IMPORTS] }] },
  },
  {
    // Tests and E2E specs: tooling allowed.
    files: ['tests/**/*.ts', 'e2e/**/*.ts', '*.config.{ts,mts,mjs}'],
    rules: { '@typescript-eslint/no-explicit-any': 'off' },
  },
];

export default config;
