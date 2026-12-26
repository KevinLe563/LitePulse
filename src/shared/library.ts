import { z } from 'zod'
import { EVENT_KINDS } from './events.ts'
import { GAME_IDS } from './games.ts'

const eventSchema = z.object({
  kind: z.enum(EVENT_KINDS),
  time: z.number(),
  start: z.number().optional(),
  end: z.number().optional(),
  name: z.string().optional(),
  headshot: z.boolean().optional(),
})

/** What LitePulse remembers about a video. Kept as one small JSON file per video. */
export const videoSchema = z.object({
  id: z.string(),
  /** Some earlier versions could make montages, which are among the clips now. */
  kind: z.preprocess((kind) => (kind === 'montage' ? 'clip' : kind), z.enum(['recording', 'clip'])),
  /** Path inside the library folder. */
  file: z.string(),
  title: z.string(),
  /** Left out when nobody knows, such as for videos that were copied into the folder. */
  game: z.enum(GAME_IDS).optional().catch(undefined),
  /**
   * When the first frame was recorded, or an edited clip was saved. In milliseconds
   * since 1970.
   */
  createdAt: z.number(),
  /** When a file that was copied into the folder got here, which can be much later. */
  addedAt: z.number().optional(),
  /** Seconds. */
  duration: z.number(),
  /** Bytes. */
  size: z.number(),
  starred: z.boolean(),
  events: z.array(eventSchema),
  /** Set while recording, so that a recording cut short can be repaired later. */
  unfinished: z.boolean().optional(),
})

export type Video = z.infer<typeof videoSchema>

/** A part of a video, in seconds. */
export interface Segment {
  start: number
  end: number
}
