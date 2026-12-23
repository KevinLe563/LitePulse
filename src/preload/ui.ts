import { contextBridge, ipcRenderer } from 'electron'
import type { Bridge } from '../shared/api.ts'

const bridge: Bridge = {
  call: (name, ...args) => ipcRenderer.invoke('call', name, ...args),
  on(name, listener) {
    const handler = (_event: unknown, message: Parameters<typeof listener>[0]) => listener(message)
    ipcRenderer.on(name, handler)
    return () => ipcRenderer.off(name, handler)
  },
}

contextBridge.exposeInMainWorld('litepulse', bridge)
