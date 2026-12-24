import { createHash } from 'node:crypto'
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { GamePacks, type PackFile } from '../src/main/games/packs.ts'

const code = (reportDelay: number) => `export default { reportDelay: ${reportDelay} }`

/** What the app would know about such a file. */
function describeFile(name: string, text: string): PackFile {
  const sha512 = createHash('sha512').update(text).digest('hex')
  return { name, size: text.length, sha512 }
}

describe('GamePacks', () => {
  let folder: string
  let online: Record<string, string>
  let requests: string[]
  let progress: Array<number | undefined>

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'litepulse-'))
    online = { 'valorant-1.mjs': code(1), 'league-1.mjs': code(2) }
    requests = []
    progress = []
  })
  afterEach(() => rm(folder, { recursive: true, force: true }))

  /** Every start of the app, and every update of it, has a new one of these. */
  function open(files = [describeFile('valorant-1.mjs', code(1)), LEAGUE]) {
    const packs: GamePacks = new GamePacks({
      folder: join(folder, 'games'),
      files: {
        valorant: files[0],
        cs2: files[1],
        tarkov: files[1],
        league: files[1],
        tft: files[1],
        aimlabs: files[1],
      },
      source: () => 'https://example.com/v1',
      fetch: async (address) => {
        requests.push(address)
        const text = online[address.replace('https://example.com/v1/', '')]
        return new Response(text, { status: text ? 200 : 404 })
      },
      onProgress: () => progress.push(packs.status.valorant.percent),
    })
    return packs
  }
  const LEAGUE = describeFile('league-1.mjs', code(2))
  const list = () => readdir(join(folder, 'games')).catch(() => [])

  it('downloads what a game needs once, and runs it', async () => {
    const packs = open()
    expect(packs.status.valorant).toEqual({ size: code(1).length, percent: undefined })
    await Promise.all([packs.download('valorant'), packs.download('valorant')])
    expect(progress).toEqual([0, 100, undefined])
    expect(await packs.load('valorant')).toEqual({ reportDelay: 1 })
    expect(await open().load('valorant')).toEqual({ reportDelay: 1 })
    expect(requests).toEqual(['https://example.com/v1/valorant-1.mjs'])
    expect(await list()).toEqual(['valorant-1.mjs'])
  })

  it('never runs anything but the file that belongs to this version of the app', async () => {
    online['valorant-1.mjs'] = 'export default { reportDelay: 666 }'
    await expect(open().load('valorant')).rejects.toThrow('not the right file')
    expect(await list()).toEqual([])

    online['valorant-1.mjs'] = code(1)
    await open().download('valorant')
    await writeFile(join(folder, 'games', 'valorant-1.mjs'), 'somebody has changed this')
    expect(await open().load('valorant')).toEqual({ reportDelay: 1 })
    expect(requests).toHaveLength(3)
  })

  it('tries again after a failure', async () => {
    const packs = open()
    const text = online['league-1.mjs']
    delete online['league-1.mjs']
    await expect(packs.download('league')).rejects.toThrow('Status 404')
    online['league-1.mjs'] = text
    await packs.download('league')
    expect(await list()).toEqual(['league-1.mjs'])
  })

  it('follows an update of the app, and deletes what nobody needs', async () => {
    await open().keepOnly(['valorant', 'league'])
    expect(await list()).toEqual(['league-1.mjs', 'valorant-1.mjs'])

    online['valorant-2.mjs'] = code(3)
    const updated = open([describeFile('valorant-2.mjs', code(3)), LEAGUE])
    // The computer was switched off in the middle of a download.
    await writeFile(join(folder, 'games', '.half.mjs'), 'export')
    await updated.keepOnly(['valorant'])
    expect(await list()).toEqual(['valorant-2.mjs'])
    expect(await updated.load('valorant')).toEqual({ reportDelay: 3 })
    await updated.keepOnly([])
    expect(await list()).toEqual([])
  })
})
