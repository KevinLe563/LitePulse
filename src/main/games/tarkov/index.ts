import type { EventDetector, GamePack } from '../detector.ts'
import { RaidTracker } from './raidTracker.ts'
import { Screen, VIEW } from './screen.ts'

function createDetector(): EventDetector {
  const tracker = new RaidTracker()
  return {
    look: (image, time) => tracker.look(new Screen(image), time),
    flush: () => tracker.flush(),
  }
}

export default {
  createDetector,
  view: VIEW,
  // Some players leave the kill list after half a second.
  looksPerSecond: 6,
  reportDelay: 1,
} satisfies GamePack
