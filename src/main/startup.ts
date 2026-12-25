import { app } from 'electron'
import { isFromStore } from './windows/store.ts'

/** No window opens when Windows starts LitePulse. */
const args = ['--hidden']

/**
 * Whether Windows starts LitePulse. Nothing means that Windows doesn't know it yet.
 *
 * Windows has a switch of its own for this, in its settings and in the Task Manager.
 */
export async function startsWithWindows(): Promise<boolean | undefined> {
  if (isFromStore) {
    const { state } = await loadTask()
    return state === 'new' ? undefined : state === 'on'
  }
  const { launchItems } = app.getLoginItemSettings({ args })
  return launchItems.find(({ scope }) => scope === 'user')?.enabled
}

/**
 * Also turns on the switch of Windows. Only the player can do that for an app from the Store,
 * so this resolves to whether it worked.
 */
export async function setStartWithWindows(isOn: boolean): Promise<boolean> {
  if (isFromStore) {
    const task = await loadTask()
    if (isOn) return (await task.enable()) === 'on'
    task.disable()
    return true
  }
  app.setLoginItemSettings({ openAtLogin: isOn, args })
  return true
}

async function loadTask() {
  const { StartupTask } = await import('./windows/startupTask.ts')
  return StartupTask.load()
}
