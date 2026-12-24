import type { EventDetector, GamePack, View } from '../detector.ts'
import { LOOKS_PER_SECOND, MatchTracker } from './matchTracker.ts'
import { findOwnRow } from './playerList.ts'
import { isMonsterRound } from './rounds.ts'

/** The list of players on the right, and the bar with the rounds at the top. */
const VIEW: View = { left: -0.115, top: 0, height: 0.824 }

function createDetector(): EventDetector {
  const tracker = new MatchTracker()
  return {
    look: (image, time) =>
      tracker.add(findOwnRow(image), isMonsterRound(image, -VIEW.left * 1080), time),
    flush: () => tracker.flush(),
    get undecidedSince() {
      return tracker.undecidedSince
    },
  }
}

export default {
  createDetector,
  view: VIEW,
  looksPerSecond: LOOKS_PER_SECOND,
  reportDelay: 3,
} satisfies GamePack
