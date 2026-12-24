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
    await button('Save clip').click()
    await app.page.getByText('Saved “').waitFor()
    const [clip] = (await app.state()).videos.filter((video) => video.kind === 'clip')
    return clip
  }
  /** Looks at what is really in the file. */
  const probe = (clip: Video) => app.ffmpeg.probe(join(app.libraryFolder, clip.file))

  it('shows every event where it happened, also those that are close together', async () => {
    const { at } = await timeline()
    const icons = app.page.getByTestId('timeline').locator('[data-kind]')
    const middles = await icons.evaluateAll((all) =>
      all.map((icon) => {
        const { left, width } = icon.getBoundingClientRect()
        return left + width / 2
      }),
    )
    expect(middles).toHaveLength(4)
    for (const [index, time] of [20, 24, 45, 70].entries()) {
      expect(Math.abs(middles[index] - at(time))).toBeLessThan(1)
    }
  })

  it('cuts out one moment and opens the new clip', async () => {
    await moment('Double kill').first().click()
    // From 8 seconds before the first kill until 5 seconds after the second.
    await expect.poll(length).toBeCloseTo(17)
    const clip = await save()
    expect(clip).toMatchObject({ title: 'Double kill', game: 'valorant', starred: false })
    expect(clip.duration).toBeCloseTo(17)
    expect((await probe(clip)).duration).toBeCloseTo(17, 0)
    expect(clip.events.map(({ time }) => Math.round(100 * time) / 100)).toEqual([8, 12])

    await button('Open').click()
    await app.page.getByRole('heading', { name: 'Double kill' }).waitFor()
    await button('Back').click()
    // The recording it came from is still there, and the list is where it was.
    await app.page.getByRole('heading', { name: 'Recordings' }).waitFor()
    expect(await app.page.getByRole('listitem').count()).toBe(1)
  })

  it('joins several moments into one clip', async () => {
    await button('Add Double kill to clip').click()
    await button('Add Death to clip').click()
    await button('Add Kill to clip').click()
    await expect.poll(length).toBeCloseTo(43)
    await button('Remove Death from clip').click()
    await expect.poll(length).toBeCloseTo(30)
    await app.page.getByRole('textbox', { name: 'Clip name' }).fill('Best of today')
    const clip = await save()
    expect(clip.title).toBe('Best of today')
    expect((await probe(clip)).duration).toBeCloseTo(30, 0)
    expect((await probe(clip)).hasAudio).toBe(true)
    expect(clip.events.map((event) => event.time)).toEqual([8, 12, 25])

    // Without any moments, it is the whole recording again.
    await button('Remove Double kill from clip').click()
    await button('Remove Kill from clip').click()
    await app.page.getByText('Pick a moment or drag the edges').waitFor()
  })

  it('trims and undoes with the keyboard', async () => {
    const { keyboard } = app.page
    await seek(10)
    await keyboard.press('i')
    await seek(60)
    await keyboard.press('o')
    await expect.poll(length).toBeCloseTo(50, 0)
    await keyboard.press('Control+z')
    await expect.poll(length).toBeCloseTo(80, 0)
    await keyboard.press('Control+y')
    await expect.poll(length).toBeCloseTo(50, 0)

    // Space plays the video, even right after a click on a button, which gets no ring from it.
    await button('Undo').click()
    await keyboard.press('Space')
    await button('Pause').waitFor()
    expect(await app.page.locator(':focus-visible').count()).toBe(0)
    await keyboard.press('Space')
    await button('Play').waitFor()

    await keyboard.press('Escape')
    await app.page.getByRole('heading', { name: 'Recordings' }).waitFor()
  })

  it('plays and pauses in full screen', async () => {
    const { keyboard, mouse } = app.page
    const video = app.page.locator('video')
    const isFullscreen = () => app.page.evaluate(() => document.fullscreenElement !== null)
    /** Everything the video did since the last time. */
    const changes = async () => {
      await app.page.waitForTimeout(400)
      return app.page.evaluate(() => {
        const { changes } = window as unknown as { changes: string[] }
        return changes.splice(0)
      })
    }
    await video.evaluate((element) => {
      const changes: string[] = []
      Object.assign(window, { changes })
      for (const name of ['play', 'pause']) {
        element.addEventListener(name, () => changes.push(name))
      }
    })

    await video.dblclick()
    await expect.poll(isFullscreen).toBe(true)
    await button('Play').waitFor()
    await changes()
    await video.click()
    expect(await changes()).toEqual(['play'])
    await video.click()
    expect(await changes()).toEqual(['pause'])
    await keyboard.press('Space')
    expect(await changes()).toEqual(['play'])
    await keyboard.press('Space')
    expect(await changes()).toEqual(['pause'])

    await app.page.getByRole('slider', { name: 'Position' }).fill('50')
    await expect.poll(position).toBeCloseTo(50)
    await mouse.move(200, 200)
    await button('Exit full screen').click()
    await expect.poll(isFullscreen).toBe(false)

    // Escape only leaves full screen, and not the editor.
    await keyboard.press('f')
    await expect.poll(isFullscreen).toBe(true)
    await keyboard.press('Escape')
    await expect.poll(isFullscreen).toBe(false)
    await app.page.waitForTimeout(300)
    expect(await app.page.getByTestId('timeline').isVisible()).toBe(true)
  })

  it('plays faster or slower', async () => {
    const { keyboard } = app.page
    const video = app.page.locator('video')
    const speed = app.page.getByRole('combobox', { name: 'Playback speed' })
    const rate = () => app.page.evaluate(() => document.querySelector('video')?.playbackRate)
    /** How far the video gets in a second. */
    const pace = async () => {
      const start = await position()
      await app.page.waitForTimeout(1000)
      return (await position()) - start
    }
    await video.hover()
    await speed.click()
    // Escape only closes the menu, and not the editor.
    await keyboard.press('Escape')
    await app.page.waitForTimeout(300)
    expect(await app.page.getByTestId('timeline').isVisible()).toBe(true)

    await speed.click()
    await app.page.getByRole('option', { name: '2×' }).click()
    await expect.poll(rate).toBe(2)
    // Keys are for the video again.
    await keyboard.press('Space')
    await button('Pause').waitFor()
    expect(await app.page.locator(':focus-visible').count()).toBe(0)
    expect(await rate()).toBe(2)

    // The menu lies on top of the video, so that is where the second click goes.
    await video.hover()
    await speed.click()
    await app.page.getByRole('option', { name: '4×' }).dblclick()
    await expect.poll(rate).toBe(4)
    await expect.poll(pace).toBeGreaterThan(3)
    // A click next to the menu closes it.
    await speed.click()
    await video.click({ position: { x: 50, y: 50 } })
    await expect.poll(() => app.page.locator('select:open').count()).toBe(0)
    // Neither of them has done anything else.
    await app.page.waitForTimeout(300)
    expect(await button('Pause').isVisible()).toBe(true)
    expect(await app.page.evaluate(() => document.fullscreenElement)).toBeNull()
    await video.click({ position: { x: 50, y: 50 } })
    await button('Play').waitFor()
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
    await drag(at(DURATION) - 3, at(50) - 3)
    await expect.poll(length).toBeCloseTo(20, 0)
    // Each drag counts as one change, even when they follow each other quickly.
    await button('Undo').click()
    await expect.poll(length).toBeCloseTo(60, 0)
    await button('Undo').click()
    await app.page.getByText('Pick a moment or drag the edges').waitFor()
  })

  it('plays the clip the way it will be', async () => {
    const { keyboard } = app.page
    await seek(43)
    await keyboard.press('i')
    await seek(46)
    await keyboard.press('o')
    await button('Add Kill to clip').click()
    await seek(44)
    await keyboard.press('Space')
    await expect.poll(position).toBeLessThan(46)
    // Goes on with the next part, 8 seconds before the kill.
    await expect.poll(position).toBeGreaterThan(62)
    await seek(74)
    await keyboard.press('Space')
    await keyboard.press('Space')
    await expect.poll(position).toBeCloseTo(75)
    await button('Play').waitFor()
    // From the end, it starts all over.
    await keyboard.press('Space')
    await expect.poll(position).toBeLessThan(46)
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
