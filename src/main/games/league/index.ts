import { type GamePack, NO_VIEW } from '../detector.ts'
import { MatchEvents } from './matchEvents.ts'

export default {
  createDetector: () => new MatchEvents(),
  view: NO_VIEW,
  looksPerSecond: 1,
  reportDelay: 3,
} satisfies GamePack
