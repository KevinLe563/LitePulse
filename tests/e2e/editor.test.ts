import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Video } from '../../src/shared/library.ts'
import { hasFfmpeg } from '../support/ffmpeg.ts'
import { TestApp } from './testApp.ts'

const DURATION = 90

describe.skipIf(!hasFfmpeg)('the editor', () => {
  let app: TestApp
  beforeEach(async () => {
    app = await TestApp.create()
    await app.addVideos([
      {
        kind: 'recording',
        title: 'Match',
        duration: DURATION,
        events: [
          { kind: 'kill', time: 20 },
          { kind: 'kill', time: 24, headshot: true },
          { kind: 'death', time: 45 },
          { kind: 'kill', time: 70 },
        ],
      },
    ])
    await app.open()
    await app.page.getByRole('button', { name: 'Recordings' }).click()
    await app.page.getByRole('listitem').getByText('Match').click()
    await app.page.waitForFunction(() => (document.querySelector('video')?.readyState ?? 0) > 1)
  })
  afterEach(() => app.remove())

  const button = (name: string) => app.page.getByRole('button', { name, exact: true })
  const moment = (name: string) =>
    app.page.getByRole('region', { name: 'Moments' }).getByRole('button', { name })
  const position = () =>
    app.page.evaluate(() => document.querySelector('video')?.currentTime ?? Number.NaN)
  const timeline = async () => {
    const box = await app.page.getByTestId('timeline').boundingBox()
    if (!box) throw new Error('There is no timeline')
    /** The point that stands for a time, as long as the whole video is shown. */
    const at = (seconds: number) => box.x + (box.width * seconds) / DURATION
    return { at, ruler: box.y + 8, track: box.y + box.height / 2 }
  }
  const seek = async (seconds: number) => {
    const { at, ruler } = await timeline()
    await app.page.mouse.click(at(seconds), ruler)
    await expect.poll(position).toBeCloseTo(seconds, 0)
  }
  /** How many seconds the new clip would have. */
  const length = async () => {
    const text = await app.page.getByTestId('length').textContent()
    const [minutes, seconds] = (text ?? '').split(':').map(Number)
    return minutes * 60 + seconds
  }
  const save = async (): Promise<Video> => {
    await button('Save as new clip').click()
    await app.page.getByText('Saved “').waitFor()
    const [clip] = (await app.state()).videos.filter((video) => video.kind === 'clip')
    return clip
  }
  /** Looks at what is really in the file. */
  const probe = (clip: Video) => app.ffmpeg.probe(join(app.libraryFolder, clip.file))

  it('cuts out one moment and opens the new clip', async () => {
    await moment('Double kill').first().click()
    // From 8 seconds before the first kill until 5 seconds after the second.
    await expect.poll(length).toBeCloseTo(17)
    const clip = await save()
    expect(clip).toMatchObject({ title: 'Double kill', game: 'valorant', starred: false })
    expect(clip.duration).toBeCloseTo(17)
    expect((await probe(clip)).duration).toBeCloseTo(17, 0)
    expect(clip.events.map((event) => event.time)).toEqual([8, 12])

    await button('Open it').click()
    await app.page.getByRole('heading', { name: 'Double kill' }).waitFor()
    await button('Back').click()
    // The recording it came from is still there, and the list is where it was.
    await app.page.getByRole('heading', { name: 'Recordings' }).waitFor()
    expect(await app.page.getByRole('listitem').count()).toBe(1)
  })

  it('joins several moments into one clip', async () => {
    await button('Add Double kill to the clip').click()
    await button('Add Kill to the clip').click()
    await expect.poll(length).toBeCloseTo(30)
    await app.page.getByText('in 2 parts, joined into one clip').waitFor()
    await app.page.getByRole('textbox', { name: 'Name of the clip' }).fill('Best of today')
    const clip = await save()
    expect(clip.title).toBe('Best of today')
    expect((await probe(clip)).duration).toBeCloseTo(30, 0)
    expect((await probe(clip)).hasAudio).toBe(true)
    expect(clip.events.map((event) => event.time)).toEqual([8, 12, 25])
  })

  it('trims, splits, removes and undoes with the keyboard', async () => {
    const { keyboard } = app.page
    await seek(10)
    await keyboard.press('i')
    await seek(60)
    await keyboard.press('o')
    await seek(30)
    await keyboard.press('s')
    await seek(40)
    await keyboard.press('s')
    await keyboard.press('ArrowLeft')
    await keyboard.press('Delete')
    // From 10 to 30, and from 40 to 60.
    await expect.poll(length).toBeCloseTo(40, 0)
    await keyboard.press('Control+z')
    await expect.poll(length).toBeCloseTo(50, 0)
    await keyboard.press('Control+y')

    // Space plays the video, even right after a button was used.
    await button('Undo (Ctrl+Z)').click()
    await keyboard.press('Space')
    await button('Pause').waitFor()
    await keyboard.press('Space')
    await button('Play').waitFor()

    await keyboard.press('Escape')
    await app.page.getByRole('heading', { name: 'Recordings' }).waitFor()
  })

  it('changes a part by dragging its edges', async () => {
    const { mouse } = app.page
    const { at, track } = await timeline()
    const drag = async (from: number, to: number) => {
      await mouse.move(from, track)
      await mouse.down()
      await mouse.move(to, track, { steps: 8 })
      await mouse.up()
    }
    await drag(at(0) + 3, at(30) + 3)
    await expect.poll(length).toBeCloseTo(60, 0)
    await drag(at(DURATION) - 3, at(50) - 3)
    await expect.poll(length).toBeCloseTo(20, 0)
    // Dragging counts as one change.
    await button('Undo (Ctrl+Z)').click()
    await expect.poll(length).toBeCloseTo(60, 0)
    await button('Keep the whole video').click()
    await expect.poll(length).toBe(90)
  })

  it('plays only the chosen parts in the preview', async () => {
    const { keyboard } = app.page
    await seek(43)
    await keyboard.press('i')
    await seek(45)
    await keyboard.press('o')
    await button('Add Kill to the clip').click()
    await keyboard.press('p')
    await expect.poll(position).toBeLessThan(45.5)
    await expect.poll(position, { timeout: 5000 }).toBeGreaterThan(62)
    await button('Pause').click()
  })

  it('leaves nothing behind when saving is cancelled', async () => {
    const result = await app.page.evaluate(async () => {
      const { litepulse } = window
      const { videos } = await litepulse.call('getState')
      const parts = [
        { start: 0, end: 40 },
        { start: 45, end: 90 },
      ]
      const saving = litepulse.call('saveClip', { videoId: videos[0].id, title: 'Never', parts })
      await litepulse.call('cancelSave')
      return saving
    })
    expect(result).toBeUndefined()
    expect((await app.state()).videos.map((video) => video.title)).toEqual(['Match'])
  })
})
