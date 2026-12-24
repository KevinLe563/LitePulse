import { type GamePack, NO_VIEW } from '../detector.ts'
import { TaskHistory } from './taskHistory.ts'

export default {
  createDetector: () => new TaskHistory(),
  view: NO_VIEW,
  looksPerSecond: 1,
  reportDelay: 5,
} satisfies GamePack
