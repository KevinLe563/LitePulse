import { type ChildProcess, spawn } from 'node:child_process'
import { once } from 'node:events'
import { copyFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { TestApp } from '../e2e/testApp.ts'
import { type MatchRow, makeMatch } from '../support/ffmpeg.ts'

/**
 * Records a window that Windows believes to be VALORANT: a video player with the name
 * of the game's program, which shows a drawn match. This is the only test of how the
 * app finds a game and captures it, because neither exists outside of Windows.
 */
describe.each(['window', 'screen'] as const)('recording the %s', (captureMethod) => {
  let app: TestApp
  let game: ChildProcess | undefined
  afterEach(async ({ task }) => {
    if (task.result?.state === 'fail') console.log(await readFile(app.logFile, 'utf8'))
    game?.kill()
    await app.remove()
  })

  it('finds the game, records it and spots what happens', async () => {
    app = await TestApp.create({ captureMethod, maxHeight: 720, quality: 'small' })
    const match = join(app.folder, 'match.mp4')
    const rows: MatchRow[] = [
      { at: 10, killer: 'me', victim: 'enemy' },
      { at: 13, killer: 'me', victim: 'enemy', headshot: true, names: [90, 130] },
      { at: 22, killer: 'enemy', victim: 'me' },
    ]
    await makeMatch(match, 45, rows, 1080)
    const program = join(app.folder, 'VALORANT-Win64-Shipping.exe')
    await copyFile(join('vendor', 'ffplay', 'ffplay.exe'), program)
    await app.open()
    const recorder = app.page.getByRole('region', { name: 'Recorder' })
    await recorder.getByText('Waiting for VALORANT').waitFor()

    const place = ['-noborder', '-left', '0', '-top', '0', '-x', '1920', '-y', '1080']
    game = spawn(program, ['-loglevel', 'error', ...place, match], { stdio: 'inherit' })
    await recorder.getByText(/Deaths\s*1/).waitFor({ timeout: 60_000 })
    game.kill()
    await once(game, 'exit')
    await recorder.getByText('Waiting for VALORANT').waitFor()

    const { videos, encoder } = await app.state()
    const [recording] = videos.filter((video) => video.kind === 'recording')
    const [clip] = videos.filter((video) => video.kind === 'clip')
    expect(recording.events.map((event) => event.kind)).toEqual(['kill', 'kill', 'death'])
    expect(recording.events[1].headshot).toBe(true)
    expect(recording.events[1].time - recording.events[0].time).toBeCloseTo(3, 0)
    expect(clip.title).toBe('Double kill')
    const file = await app.ffmpeg.probe(join(app.libraryFolder, recording.file))
    expect(file).toMatchObject({ width: 1280, height: 720 })
    expect(file.duration).toBeCloseTo(recording.duration, 1)
    console.log(`Recorded ${file.duration} seconds with ${encoder?.name}`)
  })
})
