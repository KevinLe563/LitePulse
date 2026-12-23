import type { GamePack } from '../detector.ts'
import { MatchEvents } from './matchEvents.ts'

export default {
  createDetector: () => new MatchEvents(),
  looksPerSecond: 1,
  reportDelay: 3,
} satisfies GamePack
