import { defineConfig } from 'vitest/config'

/** Tests that start the real app. They need a screen, a build, and an FFmpeg. */
export default defineConfig({
  test: { include: ['tests/e2e/*.test.ts'], testTimeout: 60_000, hookTimeout: 60_000 },
})
