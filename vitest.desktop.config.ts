// ABOUTME: Vitest configuration for desktop (Tauri) integration and e2e tests
// ABOUTME: Kept apart from the main suite because these need staged resources or a built .app

import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/desktop/**/*.test.ts'],
    fileParallelism: false,
    testTimeout: 30000,
  },
});
