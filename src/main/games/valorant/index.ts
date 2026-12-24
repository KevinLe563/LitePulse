import type { GamePack } from '../detector.ts'
import { KillFeedTracker, REPORT_DELAY } from './tracker.ts'

export default {
  createDetector: () => new KillFeedTracker(),
  view: { left: 0, top: 0.055, height: 1 / 3 },
  looksPerSecond: 5,
  reportDelay: REPORT_DELAY,
} satisfies GamePack
