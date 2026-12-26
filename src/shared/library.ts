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
  kind: z.enum(['recording', 'clip', 'montage']),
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
  /** Seconds. */
  duration: z.number(),
  /** Bytes. */
  size: z.number(),
  starred: z.boolean(),
  events: z.array(eventSchema),
  /** Whether the kills are timed to the picture. Otherwise they can be off by a tenth of a second. */
  isExact: z.boolean().optional(),
  /** Set while recording, so that a recording cut short can be repaired later. */
  unfinished: z.boolean().optional(),
})

export type Video = z.infer<typeof videoSchema>

/** A part of a video, in seconds. */
export interface Segment {
  start: number
  end: number
}
