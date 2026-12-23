import { contextBridge, ipcRenderer } from 'electron'
import type { SoundBridge } from '../shared/api.ts'

const bridge: SoundBridge = {
  send: (pcm) => ipcRenderer.send('sound', pcm),
  reportProblem: (message, details) => ipcRenderer.send('problem', message, details),
}

contextBridge.exposeInMainWorld('soundBridge', bridge)
