import { createHash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'

const INSTALLER = 'LitePulse-Setup.exe'
/** The files for the games belong to the version of the app that was built last. */
const GAMES = join('dist', 'games')

/** Offers a new version of LitePulse and the games, in place of the releases on GitHub. */
export class UpdateServer {
  /** The files that the app has asked for. */
  readonly requests: string[] = []
  /** What the app has told about itself with each request. */
  readonly headers: IncomingHttpHeaders[] = []
  private readonly answers: Record<string, string | Buffer>
  private readonly server: Server

  static async start(version: string, installer: Buffer): Promise<UpdateServer> {
    const updates = new UpdateServer(version, installer)
    for (const name of await readdir(GAMES)) {
      updates.answers[name] = await readFile(join(GAMES, name))
    }
    await new Promise<void>((resolve) => updates.server.listen(0, '127.0.0.1', resolve))
    return updates
  }

  private constructor(version: string, installer: Buffer) {
    const sha512 = createHash('sha512').update(installer).digest('base64')
    const files = [{ url: INSTALLER, sha512, size: installer.length }]
    this.answers = {
      // JSON is YAML too.
      'latest.yml': JSON.stringify({ version, files, path: INSTALLER, sha512 }),
      [INSTALLER]: installer,
    }
    this.server = createServer(({ url = '', headers }, response) => {
      // The tests also run on Linux, where the app asks for "latest-linux.yml".
      const name = new URL(url, 'http://localhost').pathname.slice(1).replace('-linux', '')
      this.requests.push(name)
      this.headers.push(headers)
      const answer = this.answers[name]
      response.writeHead(answer ? 200 : 404, { 'content-length': answer?.length ?? 0 })
      response.end(answer)
    })
  }

  /** What has to be in the `app-update.yml` of the app. */
  config(cacheFolder: string): string {
    const { port } = this.server.address() as AddressInfo
    const lines = [
      'provider: generic',
      `url: http://127.0.0.1:${port}`,
      `updaterCacheDirName: ${cacheFolder}`,
    ]
    return lines.join('\n')
  }

  async stop(): Promise<void> {
    if (!this.server.listening) return
    this.server.closeAllConnections()
    await new Promise((resolve) => this.server.close(resolve))
  }
}
