import { readFileSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { type Settings, settingsSchema } from '../shared/settings.ts'
import { writeSafely } from './files.ts'

/** The player's settings, kept in a JSON file. */
export class SettingsStore {
  private readonly file: string
  private settings: Settings
  private saving: Promise<unknown> = Promise.resolve()

  constructor(file: string, defaults: Partial<Settings>) {
    this.file = file
    this.settings = { ...settingsSchema.parse({}), ...defaults, ...readSettings(file) }
  }

  get(): Settings {
    return this.settings
  }

  /** Throws if the changes don't make sense, and then keeps the settings as they were. */
  async update(changes: Partial<Settings>): Promise<Settings> {
    this.settings = settingsSchema.parse({ ...this.settings, ...changes })
    const text = JSON.stringify(this.settings, null, 2)
    const save = this.saving.then(() => writeSafely(this.file, (file) => writeFile(file, text)))
    this.saving = save.catch(() => {})
    await save
    return this.settings
  }
}

/** A setting that is missing or makes no sense is left out, without losing the others. */
function readSettings(file: string): Partial<Settings> {
  let saved: Record<string, unknown>
  try {
    saved = JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return {}
  }
  const settings = Object.entries(settingsSchema.shape).flatMap(([key, schema]) => {
    const result = schema.safeParse(saved[key])
    return key in saved && result.success ? [[key, result.data]] : []
  })
  return Object.fromEntries(settings)
}
