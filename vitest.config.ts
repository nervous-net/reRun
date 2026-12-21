// ABOUTME: Vitest configuration for reRun test suite
// ABOUTME: Handles both server (Node) and client (jsdom) test environments

import { defineConfig } from 'vitest/config';
import path from 'path';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
    // Desktop tests need staged resources or a built .app; see vitest.desktop.config.ts
    exclude: ['tests/desktop/**', 'node_modules/**'],
    environmentMatchGlobs: [
      ['tests/client/**', 'jsdom'],
    ],
    setupFiles: ['tests/setup.ts', 'tests/client/setup.ts'],
  },
  resolve: {
    alias: {
      '@server': path.resolve(__dirname, 'server'),
      '@client': path.resolve(__dirname, 'client/src'),
    },
  },
});
