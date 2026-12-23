import type { GamePack } from '../detector.ts'
import { KillFeedTracker, REPORT_DELAY } from './tracker.ts'

export default {
  createDetector: () => new KillFeedTracker(),
  looksPerSecond: 5,
  reportDelay: REPORT_DELAY,
} satisfies GamePack
