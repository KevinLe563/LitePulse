import { defineConfig } from 'vitest/config'
import { PATIENCE } from './tests/support/patience.ts'

/** The computers that run the tests on GitHub are too slow to record several games at once. */
const oneByOne = process.env.CI ? { maxWorkers: 1, maxConcurrency: 1 } : {}

export default defineConfig({
  test: {
    ...oneByOne,
    projects: [
      { test: { name: 'unit', include: ['tests/*.test.ts'], testTimeout: 30_000 * PATIENCE } },
      // Starts the real app. Needs a build, a screen and FFmpeg.
      {
        test: {
          name: 'e2e',
          include: ['tests/e2e/*.test.ts'],
          // Two apps on one screen get in each other's way. When one closes, the mouse
          // pointer is suddenly above the other, which ends whatever is being dragged.
          fileParallelism: false,
          testTimeout: 60_000 * PATIENCE,
          hookTimeout: 60_000 * PATIENCE,
          expect: { poll: { timeout: 10_000 * PATIENCE } },
        },
      },
      // Needs a Windows computer on which LitePulse has been installed.
      {
        test: {
          name: 'installed',
          include: ['tests/installed/*.test.ts'],
          testTimeout: 120_000 * PATIENCE,
          hookTimeout: 120_000 * PATIENCE,
          expect: { poll: { timeout: 10_000 * PATIENCE } },
        },
      },
      // Needs a Windows computer with a sound card.
      {
        test: {
          name: 'sound',
          include: ['tests/sound/*.test.ts'],
          // Everything has to happen in time, and GitHub's computers can be very busy.
          retry: 1,
          testTimeout: 120_000 * PATIENCE,
          hookTimeout: 60_000 * PATIENCE,
        },
      },
    ],
  },
})
