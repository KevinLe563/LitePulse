/** Turns sound into chunks of 16-bit stereo. Runs on the browser's sound thread. */
const CHUNK_FRAMES = 2048

class SoundCollector extends AudioWorkletProcessor {
  chunk = new Int16Array(2 * CHUNK_FRAMES)
  filled = 0

  process([[left, right]]) {
    if (!left) return true
    for (let i = 0; i < left.length; i++) {
      this.chunk[this.filled++] = toInt16(left[i])
      this.chunk[this.filled++] = toInt16(right[i])
    }
    if (this.filled === this.chunk.length) {
      this.port.postMessage(this.chunk.buffer, [this.chunk.buffer])
      this.chunk = new Int16Array(2 * CHUNK_FRAMES)
      this.filled = 0
    }
    return true
  }
}

const toInt16 = (value) => Math.max(-1, Math.min(1, value)) * 32_767

registerProcessor('sound-collector', SoundCollector)
