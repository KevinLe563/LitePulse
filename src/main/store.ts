import { readFileSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import type { z } from 'zod'
import { writeSafely } from './files.ts'

/** Something that the app remembers, such as the player's settings. Kept in a JSON file. */
export class Store<Value extends object> {
  private readonly file: string
  private readonly schema: Schema<Value>
  private value: Value
  private saving: Promise<unknown> = Promise.resolve()

  constructor(file: string, schema: Schema<Value>, defaults: Partial<Value> = {}) {
    this.file = file
    this.schema = schema
    this.value = { ...schema.parse({}), ...defaults, ...readKnown(file, schema) }
  }

  get(): Value {
    return this.value
  }

  /** Throws if the changes don't make sense, and then keeps everything as it was. */
  async update(changes: Partial<Value>): Promise<Value> {
    this.value = this.schema.parse({ ...this.value, ...changes })
    const text = JSON.stringify(this.value, null, 2)
    const save = this.saving.then(() => writeSafely(this.file, (file) => writeFile(file, text)))
    this.saving = save.catch(() => {})
    await save
    return this.value
  }

  /** Resolves once nothing is being written anymore. */
  async whenSaved(): Promise<void> {
    await this.saving
  }
}

/** Has a default for everything that may not be left out. */
type Schema<Value> = z.ZodType<Value> & { shape: Record<string, z.ZodType> }

/** Whatever is missing or makes no sense is left out, without losing the rest. */
function readKnown<Value>(file: string, { shape }: Schema<Value>): Partial<Value> {
  let saved: Record<string, unknown>
  try {
    saved = JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return {}
  }
  const known = Object.entries(shape).flatMap(([key, schema]) => {
    const result = schema.safeParse(saved[key])
    return key in saved && result.success ? [[key, result.data]] : []
  })
  return Object.fromEntries(known)
}
