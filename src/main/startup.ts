import { app } from 'electron'

/** No window opens when Windows starts LitePulse. */
const args = ['--hidden']

/**
 * Whether Windows starts LitePulse. Nothing means that Windows doesn't know it yet.
 *
 * Windows has a switch of its own for this, in its settings and in the Task Manager.
 */
export function startsWithWindows(): boolean | undefined {
  const { launchItems } = app.getLoginItemSettings({ args })
  return launchItems.find(({ scope }) => scope === 'user')?.enabled
}

/** Also turns on the switch of Windows. */
export function setStartWithWindows(isOn: boolean): void {
  app.setLoginItemSettings({ openAtLogin: isOn, args })
}
