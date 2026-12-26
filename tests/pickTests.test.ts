import { readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { groupsFor, isOnlyVersion, needsOf } from '../scripts/pickTests.ts'

describe('picking the tests for a change', () => {
  const none = { recording: false, games: false }
  const everything = { recording: true, games: true }

  it.each([
    ['README.md', none],
    ['src/renderer/editor/EditorPage.tsx', none],
    ['src/renderer/settings/GameSettings.tsx', none],
    ['tests/e2e/library.test.ts', none],
    ['tests/clips.test.ts', none],
    ['src/renderer/components/events.tsx', { recording: false, games: true }],
    ['tests/e2e/recording.test.ts', { recording: false, games: true }],
    ['src/renderer/microphone.ts', everything],
    ['src/renderer/Recorder.tsx', everything],
    ['src/main/ffmpeg/capture.ts', everything],
    ['src/shared/quality.ts', everything],
    ['tests/recorder.test.ts', everything],
    ['tests/installed/usage.test.ts', everything],
    ['tests/support/ffmpeg.ts', everything],
    ['package.json', everything],
    ['.github/workflows/windows.yml', everything],
    ['scripts/pickTests.ts', everything],
    ['something/new.ts', everything],
  ])('knows what %s needs', (file, needs) => {
    expect(needsOf([file])).toEqual(needs)
    expect(needsOf(['README.md', file])).toEqual(needs)
  })

  it('always runs what is quick', () => {
    const names = (needs = none) => groupsFor(needs).map(({ name }) => name)
    expect(names(needsOf([]))).toEqual(['parts', 'window'])
    expect(names(everything)).toEqual(['parts', 'window', 'games', 'recording'])
  })

  it('knows the names of the slow tests', () => {
    const slow = readdirSync('tests').filter((name) => name.startsWith('record'))
    expect(slow).toEqual(['recorder.test.ts', 'recording.test.ts', 'recordingService.test.ts'])
    expect(readdirSync('tests/e2e')).toEqual(
      expect.arrayContaining(['recording.test.ts', 'sound.test.ts']),
    )
  })

  it('sees whether a file has more than a new version', () => {
    const lock = (version: string, zod = '4.0.0') =>
      JSON.stringify({ version, packages: { '': { version }, zod: { version: zod } } })
    expect(isOnlyVersion(lock('1.0.0'), lock('1.0.1'))).toBe(true)
    expect(isOnlyVersion(lock('1.0.0'), lock('1.0.1', '4.0.1'))).toBe(false)
    const own = (version: string, main: string) => JSON.stringify({ version, main })
    expect(isOnlyVersion(own('1.0.0', 'a'), own('1.0.1', 'a'))).toBe(true)
    expect(isOnlyVersion(own('1.0.0', 'a'), own('1.0.1', 'b'))).toBe(false)
  })
})
