import { createHash } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'

const INSTALLER = 'LitePulse-Setup.exe'

/** Offers a new version of LitePulse, in place of the releases on GitHub. */
export class UpdateServer {
  /** The files that the app has asked for. */
  readonly requests: string[] = []
  private readonly server: Server

  static async start(version: string, installer: Buffer): Promise<UpdateServer> {
    const updates = new UpdateServer(version, installer)
    await new Promise<void>((resolve) => updates.server.listen(0, '127.0.0.1', resolve))
    return updates
  }

  private constructor(version: string, installer: Buffer) {
    const sha512 = createHash('sha512').update(installer).digest('base64')
    const files = [{ url: INSTALLER, sha512, size: installer.length }]
    const answers: Record<string, string | Buffer> = {
      // JSON is YAML too.
      'latest.yml': JSON.stringify({ version, files, path: INSTALLER, sha512 }),
      [INSTALLER]: installer,
    }
    this.server = createServer(({ url = '' }, response) => {
      // The tests also run on Linux, where the app asks for "latest-linux.yml".
      const name = new URL(url, 'http://localhost').pathname.slice(1).replace('-linux', '')
      this.requests.push(name)
      const answer = answers[name]
      response.writeHead(answer ? 200 : 404, { 'content-length': answer?.length ?? 0 })
      response.end(answer)
    })
  }

  /** What has to be in the `app-update.yml` of the app. */
  config(cacheFolder: string): string {
    const { port } = this.server.address() as AddressInfo
    const url = `http://127.0.0.1:${port}`
    return JSON.stringify({ provider: 'generic', url, updaterCacheDirName: cacheFolder })
  }

  async stop(): Promise<void> {
    if (!this.server.listening) return
    this.server.closeAllConnections()
    await new Promise((resolve) => this.server.close(resolve))
  }
}
