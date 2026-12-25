import { sep } from 'node:path'
import { expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: {} }))
const { packageFamily } = await import('../src/main/windows/store.ts')

it.each([
  ['LitePulse_0.8.0.0_x64__8wekyb3d8bbwe', 'LitePulse_8wekyb3d8bbwe'],
  ['12345LiteSuite.LitePulse_1.0.0.0_x64_en-US_8wekyb3d8bbwe', undefined],
  ['12345LiteSuite.LitePulse_1.0.0.0_x64__8wekyb3d8bbwe', '12345LiteSuite.LitePulse_8wekyb3d8bbwe'],
  ['LitePulse', undefined],
])('knows what Windows calls the app in %s', (folder, family) => {
  const program = ['C:', 'Program Files', 'WindowsApps', folder, 'app', 'LitePulse.exe'].join(sep)
  expect(packageFamily(program)).toBe(family)
})
