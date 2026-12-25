import koffi from 'koffi'

export type Method = (object: unknown, ...values: unknown[]) => void

/** Calls a function of Windows that puts its answer into its last parameter. */
export function ask<Answer = unknown>(
  method: Method,
  object: unknown,
  ...values: unknown[]
): Answer {
  const answer = [null]
  method(object, ...values, answer)
  return answer[0] as Answer
}

/**
 * Describes a function of an object, which is only known by its place in the object's table.
 * Koffi knows the functions by their names, so each one needs its own.
 */
export function method(place: number, name: string, ...parameters: string[]): Method {
  const type = koffi.proto(`int32_t __stdcall ${name}(${['void *object', ...parameters]})`)
  return (object, ...values) => {
    const table = koffi.decode(object, 'void *')
    const address = koffi.decode(table, place * koffi.sizeof('void *'), 'void *')
    check(name, koffi.call(address, type, object, ...values))
  }
}

export function check(name: string, status: number): void {
  if (status < 0) throw new Error(`${name} failed: ${(status >>> 0).toString(16)}`)
}

/** The bytes of an ID, in the order that Windows wants. */
export function guid(text: string): Uint8Array {
  const bytes = Buffer.from(text.replaceAll('-', ''), 'hex')
  bytes.subarray(0, 4).reverse()
  bytes.subarray(4, 6).reverse()
  bytes.subarray(6, 8).reverse()
  return bytes
}
