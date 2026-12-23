import type { Bridge, SoundBridge } from '../shared/api.ts'

declare global {
  interface Window {
    litepulse: Bridge
    soundBridge: SoundBridge
  }
}
