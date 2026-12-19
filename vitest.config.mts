import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['server/**/*.test.ts', 'lib/**/*.test.ts', 'components/**/*.test.ts'],
    exclude: ['**/node_modules/**', 'tests/e2e/**', 'tools/**'],
    env: { NODE_ENV: 'test' },
  },
  resolve: {
    alias: {
      '@': resolve(__dirname, '.'),
      'server-only': resolve(__dirname, 'server/test/server-only-stub.ts'),
    },
  },
});
