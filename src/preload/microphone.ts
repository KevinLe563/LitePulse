import { contextBridge, ipcRenderer } from 'electron'
import { now } from '../main/clock.ts'
import type { MicrophoneBridge } from '../shared/api.ts'

/**
 * How far the computer's clock is ahead of the page's, in seconds. The two are read one
 * after the other, and Windows can interrupt that, so the shortest distance is the right one.
 */
const lead = Math.min(
  ...Array.from({ length: 10 }, () => {
    const pageTime = performance.now() / 1000
    return now() - pageTime
  }),
)

const bridge: MicrophoneBridge = {
  send: (pcm, heardAt) => ipcRenderer.send('sound', pcm, heardAt + lead),
  reportProblem: (details) => ipcRenderer.send('problem', details),
}

contextBridge.exposeInMainWorld('microphoneBridge', bridge)
