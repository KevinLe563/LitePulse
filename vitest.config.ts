import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    projects: [
      { test: { name: 'unit', include: ['tests/*.test.ts'], testTimeout: 30_000 } },
      // Starts the real app. Needs a build, a screen and FFmpeg.
      {
        test: {
          name: 'e2e',
          include: ['tests/e2e/*.test.ts'],
          testTimeout: 60_000,
          hookTimeout: 60_000,
        },
      },
      // Needs a Windows computer on which LitePulse has been installed.
      {
        test: {
          name: 'installed',
          include: ['tests/installed/*.test.ts'],
          testTimeout: 120_000,
          hookTimeout: 120_000,
        },
      },
    ],
  },
})
