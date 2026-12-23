import { createContext, type ReactNode, useContext, useEffect, useState } from 'react'
import type { Api, AppState } from '../shared/api.ts'
import { showToast } from './components/toasts.tsx'

const StateContext = createContext<AppState | undefined>(undefined)

/** Follows the state of the app, and shows the window once it is known. */
export function StateProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppState>()
  useEffect(() => {
    const stop = window.litepulse.on('state', setState)
    window.litepulse.call('getState').then(setState)
    return stop
  }, [])
  return state && <StateContext value={state}>{children}</StateContext>
}

export function useAppState(): AppState {
  const state = useContext(StateContext)
  if (!state) throw new Error('useAppState needs a StateProvider')
  return state
}

/** Asks the app to do something. If that fails, the player gets to see why. */
export async function call<Name extends keyof Api>(name: Name, ...args: Parameters<Api[Name]>) {
  try {
    return await window.litepulse.call(name, ...args)
  } catch (error) {
    showToast(describeError(error))
    return undefined
  }
}

export function describeError(error: unknown): string {
  // Electron puts its own words before the message.
  return `${error}`.replace(/^Error: Error invoking remote method '\w+': (\w*Error: )?/, '')
}
