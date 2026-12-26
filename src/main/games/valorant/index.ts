import type { EventDetector, GamePack } from '../detector.ts'
import { findRows } from './killFeed.ts'
import { KillFeedTracker, REPORT_DELAY } from './tracker.ts'

function createDetector(): EventDetector {
  const tracker = new KillFeedTracker()
  return {
    look: (image, time) => tracker.add(findRows(image), time),
    flush: () => tracker.flush(),
  }
}

export default {
  createDetector,
  view: { left: 0, top: 0.055, height: 1 / 3 },
  looksPerSecond: 5,
  reportDelay: REPORT_DELAY,
  isVisual: true,
} satisfies GamePack
