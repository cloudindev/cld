import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FlatCompat } from '@eslint/eslintrc';

// ESLint (añadido el 2026-12-19 con el panel). Reglas de Next + TypeScript; sin `any` ni `@ts-ignore`.
const compat = new FlatCompat({ baseDirectory: dirname(fileURLToPath(import.meta.url)) });

const config = [
  { ignores: ['.next/**', 'out/**', 'node_modules/**', 'tools/**', '_inventory/**', 'public/**', 'assets/**', 'next-env.d.ts', 'server/db/migrations/**'] },
  ...compat.extends('next/core-web-vitals', 'next/typescript'),
  {
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/ban-ts-comment': ['error', { 'ts-ignore': true, 'ts-nocheck': true, 'ts-expect-error': 'allow-with-description' }],
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', destructuredArrayIgnorePattern: '^_', ignoreRestSiblings: true }],
    },
  },
  {
    // Entre la web pública y el panel se navega con <a> (carga completa) a propósito: así el panel no hereda
    // Google Analytics ni Olabrain de la web (docs/panel/decisions.md, 2026-12-19).
    files: ['components/layout/AccountButton.tsx', 'components/panel/**', 'app/panel/**', 'components/compra/**', 'app/(site)/comprar/**'],
    rules: { '@next/next/no-html-link-for-pages': 'off' },
  },
];

export default config;
