/**
 * Runs in a hidden window while a game is recorded. It sends what the microphone hears to the
 * recorder, together with the time when it was heard.
 */

import { Resampler } from './resampler.ts'

const RATE = 48_000
/** Sound is sent in pieces of 40 ms, which doesn't wake up the app too often. */
const PIECE_FRAMES = 0.04 * RATE
/** Room for a second of sound, for when the computer is busy. */
const MAX_WAITING = 100
/** A microphone that doesn't work is tried again after this time, and then less and less often. */
const RETRY = { first: 100, last: 30_000 }

/** The recording should sound like the original. */
const UNCHANGED = { echoCancellation: false, noiseSuppression: false, autoGainControl: false }

void listen()

/** Goes on for as long as the window is open. */
async function listen(): Promise<void> {
  let delay = RETRY.first
  for (;;) {
    const change = nextDeviceChange()
    const startedAt = performance.now()
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: UNCHANGED })
      const [track] = stream.getAudioTracks()
      // The player may have plugged in a headset during the game.
      change.then(() => track.stop())
      await send(track)
    } catch (error) {
      window.microphoneBridge.reportProblem(`${error}`)
    }
    if (performance.now() - startedAt > RETRY.last) delay = RETRY.first
    await Promise.race([change, sleep(delay)])
    delay = Math.min(2 * delay, RETRY.last)
  }
}

/** Sends everything that a track hears, until it ends. */
async function send(track: MediaStreamTrack): Promise<void> {
  const processor = new MediaStreamTrackProcessor({ track, maxBufferSize: MAX_WAITING })
  const reader = processor.readable.getReader()
  let resampler: Resampler | undefined
  let piece = new Int16Array(2 * PIECE_FRAMES)
  let filled = 0
  let heardAt = 0
  for (;;) {
    const { value: sound, done } = await reader.read()
    if (done) return
    const { sampleRate, numberOfChannels, timestamp } = sound
    let samples = Array.from({ length: numberOfChannels }, (_, i) => readChannel(sound, i))
    let time = timestamp / 1e6
    sound.close()
    if (sampleRate !== RATE) {
      resampler ??= new Resampler(sampleRate, RATE, numberOfChannels)
      const resampled = resampler.add(samples)
      samples = resampled.samples
      time += resampled.start / sampleRate
    }

    const [left, right = left] = samples
    for (let i = 0; i < left.length; i++) {
      if (filled === 0) heardAt = time + i / RATE
      piece[filled++] = toInt16(left[i])
      piece[filled++] = toInt16(right[i])
      if (filled < piece.length) continue
      window.microphoneBridge.send(piece.buffer, heardAt)
      piece = new Int16Array(2 * PIECE_FRAMES)
      filled = 0
    }
  }
}

function readChannel(sound: AudioData, planeIndex: number): Float32Array {
  const samples = new Float32Array(sound.numberOfFrames)
  sound.copyTo(samples, { planeIndex, format: 'f32-planar' })
  return samples
}

const toInt16 = (value: number) => Math.max(-1, Math.min(1, value)) * 32_767

/** Resolves a moment after headphones or anything like that have been plugged in or out. */
async function nextDeviceChange(): Promise<void> {
  await new Promise((resolve) => {
    navigator.mediaDevices.addEventListener('devicechange', resolve, { once: true })
  })
  await sleep(500)
}

function sleep(duration: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, duration))
}
