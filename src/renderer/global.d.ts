import type { Bridge, MicrophoneBridge } from '../shared/api.ts'

declare global {
  interface Window {
    litepulse: Bridge
    microphoneBridge: MicrophoneBridge
  }

  /** TypeScript only knows this in workers. */
  class MediaStreamTrackProcessor {
    readonly readable: ReadableStream<AudioData>
    constructor(options: { track: MediaStreamTrack; maxBufferSize: number })
  }
}
