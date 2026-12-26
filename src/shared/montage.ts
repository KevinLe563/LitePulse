import { z } from 'zod'
import { eventsBetween, type GameEvent } from './events.ts'
import type { Segment } from './library.ts'

/** A montage has at most this many clips. The commands of Windows have no room for a lot more. */
export const MAX_PARTS = 100

/** How much there is to see before and after a kill. */
export const PACES = ['relaxed', 'normal', 'fast'] as const
export type Pace = (typeof PACES)[number]

/** A clip, or a part of one. */
const partSchema = z.object({ videoId: z.string(), start: z.number().min(0), end: z.number() })

/** What a montage is made of. The player can go on with it another day. */
export const montageSchema = z.object({
  /** In the order in which they are shown. */
  parts: z.array(partSchema).max(MAX_PARTS).default([]),
  /** A song in the background. */
  music: z
    .object({
      file: z.string(),
      /** When it begins, in seconds of the montage. Negative if its first ones are left out. */
      start: z.number(),
      /** Whether the player has moved it there. */
      isPlaced: z.boolean().optional(),
    })
    .optional(),
  /** How loud the clips and the song are, from 0 to 1. */
  clipVolume: z.number().min(0).max(1).default(1),
  musicVolume: z.number().min(0).max(1).default(0.4),
  /** Set once the clips have been cut to what happens in them, and to the music. */
  pace: z.enum(PACES).optional().catch(undefined),
  /** Whether the player has put the clips in this order. */
  isArranged: z.boolean().optional(),
})

export type Montage = z.infer<typeof montageSchema>
export type MontagePart = z.infer<typeof partSchema>

export const EMPTY_MONTAGE: Montage = {
  ...montageSchema.parse({}),
  ...{ music: undefined, pace: undefined, isArranged: undefined },
}

export const montageRequestSchema = montageSchema.extend({
  title: z.string().trim().min(1).max(100),
  parts: z.array(partSchema).min(1).max(MAX_PARTS),
})

export type MontageRequest = z.infer<typeof montageRequestSchema>

/** What the window has to know about a song to show and play it. */
export interface Song {
  /** The window can play `media://song/<id>`. */
  id: string
  /** Seconds. */
  duration: number
  /** How loud it is, from 0 to 255, `LOUDNESS_RATE` times a second. */
  loudness: Uint8Array
  /** When its beats are, in seconds. Empty if it has no clear beat. */
  beats: number[]
  /** The beat at which everything gets louder at once, if there is one. */
  drop?: number
}

export const LOUDNESS_RATE = 50

/** How long a song takes to fade away at the end of a montage, in seconds. */
export const FADE = 2

/** The events that can be seen once parts of videos have been put behind each other. */
export function eventsInParts(parts: Array<Segment & { events: GameEvent[] }>): GameEvent[] {
  let offset = 0
  return parts.flatMap(({ events, start, end }) => {
    const visible = eventsBetween(events, start, end, offset)
    offset += end - start
    return visible
  })
}
