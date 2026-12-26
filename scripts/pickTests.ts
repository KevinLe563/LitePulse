import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'

/**
 * Picks the tests that a change needs. The Windows workflow runs this first.
 *
 * It looks at everything that is new since the last version that passed. So whatever a
 * failed or cancelled run has left open is tested the next time.
 */

export interface Needs {
  /** Recording for real, with the sound, on a screen. These tests take the longest. */
  recording: boolean
  /** What the window shows while a game is recorded. */
  games: boolean
}

const EVERYTHING: Needs = { recording: true, games: true }

/**
 * What only needs some of the tests. The first that fits counts, and whatever fits none of
 * them needs everything.
 */
const RULES: Array<[path: RegExp, needs: Needs]> = [
  // Texts and pictures for GitHub.
  [/^(pictures\/.*|[^/]+\.md|LICENSE)$/, { recording: false, games: false }],
  // Pages that have nothing to do with a recording that is going on.
  [/^src\/renderer\/(editor|library|montage|settings)\//, { recording: false, games: false }],
  [
    /^src\/renderer\/(components\/.*|(App|Rail|Version)\..*|state\.tsx|format\.ts|app\.css)$/,
    { recording: false, games: true },
  ],
  [/^tests\/e2e\/(recording|sound)\.test\.ts$/, { recording: false, games: true }],
  // Tests that always run.
  [/^tests\/e2e\/\w+\.test\.ts$/, { recording: false, games: false }],
  [/^tests\/(?!record)\w+\.test\.ts$/, { recording: false, games: false }],
]

export function needsOf(files: string[]): Needs {
  const all = files.map((file) => RULES.find(([path]) => path.test(file))?.[1] ?? EVERYTHING)
  return { recording: all.some((it) => it.recording), games: all.some((it) => it.games) }
}

/** The names and commands of the tests that run next to each other. */
export function groupsFor({ recording, games }: Needs) {
  return [
    { name: 'parts', command: 'npm test -- --exclude "**/record*.test.ts"' },
    {
      name: 'window',
      command: 'npm run test:e2e -- --exclude "**/recording.test.ts" --exclude "**/sound.test.ts"',
    },
    ...(games ? [{ name: 'games', command: 'npm run test:e2e -- recording sound' }] : []),
    ...(recording ? [{ name: 'recording', command: 'npm test -- record' }] : []),
  ]
}

/** Whether a file with the version in it is the same apart from that. */
export function isOnlyVersion(before: string, after: string): boolean {
  const withoutVersion = (text: string) => {
    const { version: _, packages, ...rest } = JSON.parse(text)
    if (packages?.['']) delete packages[''].version
    return JSON.stringify({ ...rest, packages })
  }
  return withoutVersion(before) === withoutVersion(after)
}

interface Run {
  id: number
  event: string
  head_sha: string
}

const git = (...args: string[]) =>
  execFileSync('git', args, { encoding: 'utf8', maxBuffer: 2 ** 28, stdio: 'pipe' })

async function ask<Answer>(path: string): Promise<Answer> {
  const { GITHUB_API_URL, GITHUB_REPOSITORY, GH_TOKEN } = process.env
  const response = await fetch(`${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}/actions/${path}`, {
    headers: { authorization: `Bearer ${GH_TOKEN}` },
  })
  if (!response.ok) throw new Error(`GitHub says ${response.status} for ${path}`)
  return (await response.json()) as Answer
}

/** The latest runs of this workflow for the main branch that have passed, newest first. */
async function findPassed(): Promise<Run[]> {
  const path = 'workflows/windows.yml/runs?branch=master&status=success&per_page=50'
  const { workflow_runs } = await ask<{ workflow_runs: Run[] }>(path)
  // Somebody else's pull request can come from a branch with the same name.
  return workflow_runs.filter(({ event }) => event !== 'pull_request' && event !== 'release')
}

/** The run that has already tested a version, if its installer is still there. */
async function findInstaller(commit: string): Promise<number | undefined> {
  for (const { id, head_sha } of await findPassed()) {
    if (head_sha !== commit) continue
    const { artifacts } = await ask<{ artifacts: Array<{ name: string; expired: boolean }> }>(
      `runs/${id}/artifacts?per_page=100`,
    )
    if (artifacts.some(({ name, expired }) => name === 'LitePulse-Setup' && !expired)) return id
  }
  return undefined
}

function isAncestor(commit: string): boolean {
  try {
    git('merge-base', '--is-ancestor', commit, 'HEAD')
    return true
  } catch {
    return false
  }
}

/** Everything that differs from a version, without files where only the number has changed. */
function changesSince(commit: string): string[] {
  // With renames, only the new name would be here.
  const files = git('diff', '--name-only', '--no-renames', commit, 'HEAD').split('\n')
  return files.filter((file) => {
    if (file !== 'package.json' && file !== 'package-lock.json') return file !== ''
    return !isOnlyVersion(git('show', `${commit}:${file}`), git('show', `HEAD:${file}`))
  })
}

async function pick(): Promise<{ needs: Needs; installer?: number }> {
  const event = process.env.GITHUB_EVENT_NAME
  if (event === 'release') {
    const installer = await findInstaller(git('rev-parse', 'HEAD').trim())
    console.log(installer ? `Already tested in run ${installer}` : 'Not tested yet')
    return { needs: EVERYTHING, installer }
  }
  if (event !== 'push' && event !== 'pull_request') return { needs: EVERYTHING }
  const passed = (await findPassed()).find(({ head_sha }) => isAncestor(head_sha))
  if (!passed) return { needs: EVERYTHING }
  const files = changesSince(passed.head_sha)
  console.log([`New since ${passed.head_sha}:`, ...files].join('\n'))
  return { needs: needsOf(files) }
}

if (import.meta.main) {
  // When in doubt, everything is tested.
  const { needs, installer } = await pick().catch((error) => {
    console.log(error)
    return { needs: EVERYTHING, installer: undefined }
  })
  const lines = [
    `recording=${needs.recording}`,
    `groups=${JSON.stringify(groupsFor(needs))}`,
    `installer=${installer ?? ''}`,
  ]
  console.log(lines.join('\n'))
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${lines.join('\n')}\n`)
}
