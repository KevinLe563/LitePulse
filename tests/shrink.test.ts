import { mkdtemp, readdir, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Ffmpeg, type VideoInfo } from '../src/main/ffmpeg/ffmpeg.ts'
import { planShrink, shrink } from '../src/main/ffmpeg/shrink.ts'
import { FFMPEG, hasFfmpeg } from './support/ffmpeg.ts'

const MEGABYTE = 1_000_000
const video = (duration: number, more: Partial<VideoInfo> = {}): VideoInfo => ({
  ...{ duration, width: 1920, height: 1080, fps: 60, hasAudio: true },
  ...more,
})

describe('the plan for a smaller copy', () => {
  it('keeps the size of the picture as long as that looks good', () => {
    const heights = [15, 30, 60, 120, 240].map((seconds) => {
      return planShrink(video(seconds), 20 * MEGABYTE)?.height
    })
    expect(heights).toEqual([1080, 1080, 720, 720, 480])
  })

  it('never plans more than fits', () => {
    for (const seconds of [10, 45, 100, 300]) {
      const plan = planShrink(video(seconds), 20 * MEGABYTE)
      if (!plan) throw new Error('This should fit')
      expect(((plan.video + plan.audio) * 1000 * seconds) / 8).toBeLessThan(20 * MEGABYTE)
    }
  })

  it('never makes the picture larger, and leaves the frames alone unless there are too many', () => {
    expect(planShrink(video(10, { height: 720 }), 20 * MEGABYTE)).toMatchObject({ height: 720 })
    expect(planShrink(video(10), 20 * MEGABYTE)?.fps).toBeUndefined()
    expect(planShrink(video(10, { fps: 119.7 }), 20 * MEGABYTE)?.fps).toBe(60)
  })

  it('gives up on videos that are too long', () => {
    expect(planShrink(video(3600), 20 * MEGABYTE)).toBeUndefined()
  })
})

describe.skipIf(!hasFfmpeg)('a smaller copy', () => {
  const ffmpeg = new Ffmpeg(FFMPEG)
  let folder: string
  let source: string
  beforeAll(async () => {
    folder = await mkdtemp(join(tmpdir(), 'litepulse-'))
    source = join(folder, 'source.mp4')
    // Noise is the hardest to make small. There is a flash and a beep after 2 seconds.
    await ffmpeg.run([
      ...['-f', 'lavfi', '-i', 'color=gray:size=640x360:rate=120:duration=4'],
      ...['-f', 'lavfi', '-i', 'sine=frequency=1000:sample_rate=48000:duration=4'],
      ...['-vf', "noise=alls=40:allf=t,drawbox=c=white:t=fill:enable='gte(t,2)*lt(t,2.2)'"],
      ...['-af', "volume='gte(t,2)*lt(t,2.2)':eval=frame", '-c:v', 'libx264'],
      ...['-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', source],
    ])
  })
  afterAll(() => rm(folder, { recursive: true, force: true }))

  const options = async (target: string, bytes: number) => {
    const info = await ffmpeg.probe(source)
    const plan = planShrink(info, bytes)
    if (!plan) throw new Error('This should fit')
    const { signal } = new AbortController()
    return { source, target, bytes, plan, duration: info.duration, onProgress: () => {}, signal }
  }

  it('is small enough, and the sound still fits the picture', async () => {
    const target = join(folder, 'copy.mp4')
    const seen: number[] = []
    const bytes = 0.7 * MEGABYTE
    await shrink(ffmpeg, {
      ...(await options(target, bytes)),
      onProgress: (progress) => seen.push(progress),
    })
    const { size } = await stat(target)
    expect(size).toBeLessThanOrEqual(bytes)
    expect(size).toBeGreaterThan(bytes * 0.8)
    expect(seen).toEqual(seen.toSorted((a, b) => a - b))
    expect((await ffmpeg.probe(target)).fps).toBeCloseTo(60, 0)

    const log = await ffmpeg.run([
      ...['-i', target, '-filter_complex'],
      '[0:v]blackframe=amount=0:threshold=1,signalstats,metadata=print:key=lavfi.signalstats.YAVG[v];[0:a]silencedetect=noise=-30dB:duration=0.5[a]',
      ...['-map', '[v]', '-map', '[a]', '-f', 'null', '-'],
    ])
    const frames = [...log.matchAll(/pts_time:([\d.]+)[\s\S]*?YAVG=([\d.]+)/g)]
    const flash = Number(frames.find(([, , light]) => Number(light) > 180)?.[1])
    const beep = Number(log.match(/silence_end: ([\d.]+)/)?.[1])
    expect(flash).toBeCloseTo(2, 1)
    expect(Math.abs(flash - beep)).toBeLessThan(0.025)
  })

  it('leaves nothing behind when it is cancelled', async () => {
    const cancel = new AbortController()
    const target = join(folder, 'cancelled.mp4')
    const making = shrink(ffmpeg, {
      ...(await options(target, 0.7 * MEGABYTE)),
      onProgress: () => cancel.abort(),
      signal: cancel.signal,
    })
    await expect(making).rejects.toThrow()
    expect((await readdir(folder)).filter((name) => /cancelled|^\./.test(name))).toEqual([])
  })
})
