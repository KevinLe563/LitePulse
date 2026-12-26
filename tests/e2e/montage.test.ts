import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { hasFfmpeg } from '../support/ffmpeg.ts'
import { makeSong, toWav } from '../support/song.ts'
import { TestApp } from './testApp.ts'

const HOUR = 3_600_000

describe.skipIf(!hasFfmpeg)('montages', () => {
  let app: TestApp
  beforeEach(async () => {
    app = await TestApp.create()
    const createdAt = Date.now()
    await app.addVideos([
      { title: 'Ace', duration: 10, events: [{ kind: 'kill', time: 4 }], createdAt },
      {
        title: 'Double kill',
        duration: 6,
        events: [
          { kind: 'kill', time: 1 },
          { kind: 'kill', time: 3 },
        ],
        createdAt: createdAt - HOUR,
      },
      { title: 'Whiff', duration: 4, createdAt: createdAt - 2 * HOUR },
      { kind: 'recording', title: 'Match', createdAt: createdAt - 3 * HOUR },
    ])
  })
  afterEach(() => app.remove())

  const button = (name: string) => app.page.getByRole('button', { name, exact: true })
  const openTab = (name: string) =>
    app.page.getByRole('navigation').getByRole('button', { name }).click()
  /** One of the clips to choose from. */
  const choice = (title: string) =>
    app.page.getByRole('region', { name: 'Clips' }).getByRole('button', { name: title })
  /** What the app would go on with after a restart: "Ace 0-10", for example. */
  const parts = async () => {
    const { montage, videos } = await app.state()
    const round = (seconds: number) => Math.round(10 * seconds) / 10
    return montage.parts.map(({ videoId, start, end }) => {
      const title = videos.find(({ id }) => id === videoId)?.title
      return `${title} ${round(start)}-${round(end)}`
    })
  }
  /** Waits until a clip can be seen, and returns how far into the clip that is. */
  const waitForPicture = async (title: string) => {
    const { videos } = await app.state()
    const id = videos.find((video) => video.title === title)?.id
    const video = app.page.locator(`video[data-front][data-video="${id}"]`)
    await video.waitFor()
    return video.evaluate((element: HTMLVideoElement) => element.currentTime)
  }
  const length = async () => {
    const text = await app.page.getByTestId('length').textContent()
    const [minutes, seconds] = (text ?? '').split(':').map(Number)
    return minutes * 60 + seconds
  }
  /** Where a time of the montage is on the screen, among the clips or in the song below. */
  const place = async (row: 'clips' | 'song', seconds: number) => {
    const box = await app.page.getByTestId('timeline').boundingBox()
    if (!box) throw new Error('There is no timeline')
    const x = box.x + (box.width * seconds) / (await length())
    return [x, box.y + (row === 'clips' ? 40 : 110)] as const
  }
  /** Drags something from one time to another. The offset is for hitting an edge, in pixels. */
  const drag = async (row: 'clips' | 'song', from: number, to: number, offset = 0) => {
    const [[start, y], [end]] = [await place(row, from), await place(row, to)]
    const { mouse } = app.page
    await mouse.move(start + offset, y)
    await mouse.down()
    await mouse.move(end + offset, y, { steps: 5 })
    // Keys don't do anything as long as something is being dragged.
    await app.page.keyboard.press('Delete')
    await mouse.up()
  }

  it('puts clips together with a song', async () => {
    const song = join(app.folder, 'My song.wav')
    await app.ffmpeg.run(['-f', 'lavfi', '-i', 'sine=frequency=550:duration=60', song])
    await app.open()
    const { page } = app
    await app.evaluate(
      ({ dialog }, filePaths) => {
        dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths })
      },
      [song],
    )

    await openTab('Montages')
    await page.getByRole('heading', { name: 'No montages yet' }).waitFor()
    await page.getByRole('navigation').getByText('Beta').hover()
    await page.getByRole('tooltip').getByText('Still in development').waitFor()
    await page.mouse.move(0, 0)
    await page.getByRole('tooltip').waitFor({ state: 'detached' })
    await button('New montage').click()
    await page.getByText('Pick the clips you want').waitFor()
    for (const title of ['Whiff', 'Double kill', 'Ace']) await choice(title).click()
    await expect.poll(parts).toEqual(['Whiff 0-4', 'Double kill 0-6', 'Ace 0-10'])
    expect(await length()).toBe(20)

    // The last one goes to the front, and loses its first 2 seconds.
    await drag('clips', 15, 3)
    await expect.poll(parts).toEqual(['Ace 0-10', 'Whiff 0-4', 'Double kill 0-6'])
    await drag('clips', 0, 2, 3)
    await expect.poll(parts).toEqual(['Ace 2-10', 'Whiff 0-4', 'Double kill 0-6'])
    expect(await length()).toBe(18)
    // The one that is the last now loses its last 3 seconds.
    await drag('clips', 18, 15, -3)
    await expect.poll(parts).toEqual(['Ace 2-10', 'Whiff 0-4', 'Double kill 0-3'])

    // A click shows what is there, and the Delete key takes it out.
    await page.mouse.click(...(await place('clips', 10)))
    expect(await waitForPicture('Whiff')).toBeCloseTo(2, 0)
    await page.keyboard.press('Delete')
    await expect.poll(parts).toEqual(['Ace 2-10', 'Double kill 0-3'])
    await page.keyboard.press('Control+z')
    await expect.poll(parts).toEqual(['Ace 2-10', 'Whiff 0-4', 'Double kill 0-3'])

    await button('Add music').click()
    await page.getByText('My song', { exact: true }).waitFor()
    await drag('song', 5, 6)
    const start = async () => (await app.state()).montage.music?.start
    await expect.poll(start).toBeCloseTo(1, 1)
    await page.getByRole('slider', { name: 'Music volume' }).press('ArrowRight')
    await expect.poll(async () => (await app.state()).montage.musicVolume).toBeCloseTo(0.45)

    // From one clip to the next, with the song in the background.
    await page.mouse.click(...(await place('clips', 7)))
    expect(await waitForPicture('Ace')).toBeCloseTo(9, 0)
    await page.keyboard.press('Space')
    await waitForPicture('Whiff')
    const distance = await page.evaluate(() => {
      const video = document.querySelector<HTMLVideoElement>('video[data-front]')
      const audio = document.querySelector('audio')
      // This clip begins 8 seconds after the montage, and 7 after the song.
      return audio && video && !audio.paused && audio.currentTime - video.currentTime
    })
    expect(distance).toBeCloseTo(7, 0)
    await page.keyboard.press('Space')

    await page.getByRole('textbox', { name: 'Montage name' }).fill('Best of today')
    await button('Save montage').click()
    await page.getByText('Saved “Best of today”').waitFor()
    const [montage] = (await app.state()).videos
    expect(montage).toMatchObject({ kind: 'montage', game: 'valorant', starred: true })
    expect(montage.duration).toBeCloseTo(15, 0)
    expect(montage.events.map(({ time }) => Math.round(time))).toEqual([2, 13, 15])
    const file = await app.ffmpeg.probe(join(app.libraryFolder, montage.file))
    expect(file).toMatchObject({ width: 640, height: 360, hasAudio: true })

    // Everything is still there after a look at it, but the next montage starts from scratch.
    await button('Open').click()
    await page.getByRole('heading', { name: 'Best of today' }).waitFor()
    await button('Back').click()
    await page.getByText('My song', { exact: true }).waitFor()
    expect(await length()).toBe(15)
    await button('Back').click()
    await page.getByRole('listitem').getByText('Best of today').waitFor()
    await button('New montage').click()
    await page.getByText('Pick the clips you want').waitFor()
  })

  it('matches the clips to the music', async () => {
    const song = join(app.folder, 'My song.wav')
    // The loud part begins after 16.4 seconds, and there are two beats per second.
    await writeFile(song, toWav(makeSong({ tempo: 120, start: 0.4, bars: 16, dropBar: 8 })))
    await app.open()
    const { page } = app
    await app.evaluate(
      ({ dialog }, filePaths) => {
        dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths })
      },
      [song],
    )
    await openTab('Montages')
    await button('New montage').click()
    await choice('Whiff').click()
    await choice('Double kill').waitFor()
    // There is nothing to trim to yet.
    expect(await button('Trim to the action').count()).toBe(0)
    await choice('Double kill').click()
    await choice('Ace').click()
    await button('Trim to the action').click()
    await expect.poll(parts).toEqual(['Whiff 0-4', 'Double kill 0.1-3.9', 'Ace 3.1-4.9'])

    // It could be matched to the music now.
    await button('Add music').click()
    await button('Match the music').click()
    const onBeats = async () => {
      const { montage, videos } = await app.state()
      let time = -(montage.music?.start ?? 0)
      const times = montage.parts.flatMap(({ videoId, start, end }) => {
        const kill = videos.find(({ id }) => id === videoId)?.events.at(-1)?.time
        const from = time
        time += end - start
        return kill === undefined ? [time] : [from + kill - start, time]
      })
      return times.every((at) => Math.abs((2 * (at - 0.4)) % 1) < 0.1 || (2 * (at - 0.4)) % 1 > 0.9)
    }
    await expect.poll(async () => (await app.state()).montage.pace).toBe('normal')
    await expect.poll(onBeats).toBe(true)
    // The double kill gets the drop, with one clip before it and one after it.
    const order = async () => (await parts()).map((part) => part.split(' ')[0])
    expect(await order()).toEqual(['Whiff', 'Double', 'Ace'])
    // Two seconds are four beats, so both kills of the double kill are on one.
    const lines = page.getByTestId('kills-on-beats')
    await expect.poll(() => lines.getAttribute('data-amount')).toBe('3')

    const normal = await length()
    await button('Relaxed').click()
    await expect.poll(length).toBeGreaterThan(normal)
    expect(await onBeats()).toBe(true)
    await button('Undo').click()
    await expect.poll(length).toBe(normal)
    expect(await button('Normal').getAttribute('aria-pressed')).toBe('true')

    // Whatever the player changes stays that way, and the rest can be matched again.
    await drag('clips', normal - 0.5, 0.2)
    await expect.poll(order).toEqual(['Ace', 'Whiff', 'Double'])
    await button('Match the music').click()
    await button('Fast').click()
    await expect.poll(async () => (await app.state()).montage.pace).toBe('fast')
    expect(await order()).toEqual(['Ace', 'Whiff', 'Double'])
    expect(await onBeats()).toBe(true)
  })

  it('goes on with an unfinished montage', async () => {
    await app.open()
    await app.page.getByRole('listitem').first().waitFor()
    const select = async (...titles: string[]) => {
      await button('Select').click()
      for (const title of titles) await app.page.getByRole('checkbox', { name: title }).click()
    }
    await select('Ace', 'Whiff')
    await button('Make montage').click()
    // The oldest one comes first.
    await expect.poll(parts).toEqual(['Whiff 0-4', 'Ace 0-10'])
    await button('Back').click()
    await app.page.getByRole('heading', { name: 'Clips' }).waitFor()

    await app.close()
    await app.open()
    await select('Double kill', 'Ace')
    await button('Add to montage').click()
    await expect.poll(parts).toEqual(['Whiff 0-4', 'Ace 0-10', 'Double kill 0-6'])

    // One of the clips is deleted, maybe to free up space.
    const whiff = (await app.state()).videos.find(({ title }) => title === 'Whiff')
    await app.page.evaluate((id) => window.litepulse.call('deleteVideo', id, true), `${whiff?.id}`)
    await expect.poll(length).toBe(16)
    await button('Back').click()
    await openTab('Montages')
    await button('Continue montage').click()
    await expect.poll(parts).toEqual(['Ace 0-10', 'Double kill 0-6'])

    await button('Start over').click()
    await app.page.getByText('Pick the clips you want').waitFor()
    await button('Back').click()
    await button('New montage').waitFor()
  })
})
