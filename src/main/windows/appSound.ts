import koffi from 'koffi'
import { AUDIO_CLIENT } from './audioApi.ts'
import { check, guid, method } from './objects.ts'

/** Something that hears apps instead of speakers. */
const DEVICE = 'VAD\\Process_Loopback'
const LISTEN_TO_PROCESS = 1
/** Also hears the programs that the process has started. */
const WITH_CHILDREN = 0
const BYTES = 65
/** How long Windows gets to open an app. In milliseconds. */
const TIMEOUT = 5000

const UNKNOWN = guid('00000000-0000-0000-C000-000000000046')
/** Says that every thread may use the object. */
const AGILE = guid('94EA2B94-E9CC-49E0-C0FF-EE64CA8F5B90')
const WAITS_FOR_SOUND = guid('41D949AB-9862-444A-80F6-C261334DA5EB')
const NOT_SUPPORTED = 0x8000_4002 | 0

/** Creates a function that opens the sound of a single process. It returns an audio client. */
export function createProcessOpener(): (process: number) => Promise<unknown> {
  koffi.struct('AUDIOCLIENT_ACTIVATION_PARAMS', {
    type: 'int32_t',
    process: 'uint32_t',
    mode: 'int32_t',
  })
  // The part of a PROPVARIANT that says where some bytes are.
  koffi.struct('PROPVARIANT', {
    type: 'uint16_t',
    reserved: koffi.array('uint16_t', 3),
    size: 'uint32_t',
    data: 'AUDIOCLIENT_ACTIVATION_PARAMS *',
  })
  const activate = koffi
    .load('mmdevapi.dll')
    .func(
      'int32_t __stdcall ActivateAudioInterfaceAsync(const char16_t *device, const void *interface, const PROPVARIANT *options, void *handler, _Out_ void **operation)',
    )
  const getResult = method(3, 'GetActivateResult', '_Out_ int32_t *status', '_Out_ void **object')
  const release = method(2, 'Release_Operation')

  /** What to do when Windows is done, by the address of the operation. */
  const waiting = new Map<bigint, () => void>()
  const handler = createHandler((operation) => waiting.get(operation)?.())

  return async (process) => {
    const data = { type: LISTEN_TO_PROCESS, process, mode: WITH_CHILDREN }
    const size = koffi.sizeof('AUDIOCLIENT_ACTIVATION_PARAMS')
    const options = { type: BYTES, reserved: [0, 0, 0], size, data }
    const operation = [null]
    check(
      'ActivateAudioInterfaceAsync',
      activate(DEVICE, AUDIO_CLIENT, options, handler, operation),
    )

    const address = koffi.address(operation[0])
    try {
      await new Promise<void>((resolve, reject) => {
        waiting.set(address, resolve)
        setTimeout(reject, TIMEOUT, new Error('Windows did not open the sound of an app.'))
      })
      const [status, client] = [[0], [null]]
      getResult(operation[0], status, client)
      check('Opening the sound of an app', status[0])
      return client[0]
    } finally {
      waiting.delete(address)
      release(operation[0])
    }
  }
}

/**
 * Creates the object that Windows calls when it is done. That happens on another thread, and
 * Koffi passes it on to ours. The object is never thrown away.
 */
export function createHandler(onDone: (operation: bigint) => void): unknown {
  const pointer = koffi.sizeof('void *')
  const functions = [
    koffi.register(
      (self: bigint, wanted: bigint, answer: bigint) => {
        const id = Buffer.from(koffi.decode(wanted, 'uint8_t', 16))
        const isKnown = [UNKNOWN, AGILE, WAITS_FOR_SOUND].some((known) => id.equals(known))
        koffi.encode(answer, 'void *', isKnown ? self : null)
        return isKnown ? 0 : NOT_SUPPORTED
      },
      koffi.pointer(
        koffi.proto(
          'int32_t __stdcall Handler_QueryInterface(void *self, const void *interface, void *object)',
        ),
      ),
    ),
    ...['Handler_AddRef', 'Handler_Release'].map((name) =>
      koffi.register(() => 1, koffi.pointer(koffi.proto(`uint32_t __stdcall ${name}(void *self)`))),
    ),
    koffi.register(
      (_self: bigint, operation: bigint) => {
        onDone(operation)
        return 0
      },
      koffi.pointer(
        koffi.proto('int32_t __stdcall Handler_ActivateCompleted(void *self, void *operation)'),
      ),
    ),
  ]
  const table = koffi.alloc('void *', functions.length)
  for (const [i, address] of functions.entries()) {
    koffi.encode(table, i * pointer, 'void *', address)
  }
  const object = koffi.alloc('void *', 1)
  koffi.encode(object, 'void *', table)
  return object
}
