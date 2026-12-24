import koffi from 'koffi'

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

type Method = (object: unknown, ...values: unknown[]) => void

export const ANY_CONTEXT = 0x17
/** Speakers and headphones, not microphones. */
export const OUTPUT = 0
/** Windows can have another device for calls. */
export const FOR_GAMES = 0
/** Other programs can use the device at the same time. */
export const SHARED = 0
/** Lets Windows convert between the format of the device and ours. */
export const CONVERT = 0x8000_0000 + 0x800_0000

const DEVICE_LIST = {
  type: guid('BCDE0395-E52F-467C-8E3D-C4579291692E'),
  interface: guid('A95664D2-9614-4F35-A746-DE8DB63617E6'),
}
export const SESSION_MANAGER = guid('77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F')
export const SESSION = guid('BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D')
export const AUDIO_CLIENT = guid('1CB9AD4C-DBFA-4C32-B178-C2F568A703B2')
export const CAPTURE_CLIENT = guid('C8ADBD64-E71E-48A0-A4DE-185C395CD317')
export const RENDER_CLIENT = guid('F294ACFC-3146-4483-A7BF-ADDCA7C260E2')

/** The bytes of an ID, in the order that Windows wants. */
function guid(text: string): Uint8Array {
  const bytes = Buffer.from(text.replaceAll('-', ''), 'hex')
  bytes.subarray(0, 4).reverse()
  bytes.subarray(4, 6).reverse()
  bytes.subarray(6, 8).reverse()
  return bytes
}

/** Describes sound whose samples are 16-bit numbers. */
export function pcmFormat(channels: number, rate: number) {
  return {
    wFormatTag: 1,
    nChannels: channels,
    nSamplesPerSec: rate,
    nAvgBytesPerSec: 2 * channels * rate,
    nBlockAlign: 2 * channels,
    wBitsPerSample: 16,
    cbSize: 0,
  }
}

export type AudioApi = ReturnType<typeof loadAudioApi>

/** The parts of Windows that have to do with sound. */
export function loadAudioApi() {
  const ole32 = koffi.load('ole32.dll')
  const createInstance = ole32.func(
    'int32_t __stdcall CoCreateInstance(const void *type, void *outer, uint32_t context, const void *interface, _Out_ void **object)',
  )
  const freeMemory = ole32.func('void __stdcall CoTaskMemFree(void *memory)')

  koffi.struct('WAVEFORMATEX', {
    wFormatTag: 'uint16_t',
    nChannels: 'uint16_t',
    nSamplesPerSec: 'uint32_t',
    nAvgBytesPerSec: 'uint32_t',
    nBlockAlign: 'uint16_t',
    wBitsPerSample: 'uint16_t',
    cbSize: 'uint16_t',
  })

  /** Describes a function of an object, which is only known by its place in the object's table. */
  function method(place: number, name: string, ...parameters: string[]): Method {
    const type = koffi.proto(`int32_t __stdcall ${name}(${['void *object', ...parameters]})`)
    return (object, ...values) => {
      const table = koffi.decode(object, 'void *')
      const address = koffi.decode(table, place * koffi.sizeof('void *'), 'void *')
      check(name, koffi.call(address, type, object, ...values))
    }
  }

  function check(name: string, status: number): void {
    if (status < 0) throw new Error(`${name} failed: ${(status >>> 0).toString(16)}`)
  }

  function createDeviceList(): unknown {
    const { type, interface: kind } = DEVICE_LIST
    const list = [null]
    check('CoCreateInstance', createInstance(type, null, ANY_CONTEXT, kind, list))
    return list[0]
  }

  const getId = method(5, 'GetId', '_Out_ void **id')
  function readId(device: unknown): string {
    const address = ask(getId, device)
    const id = koffi.decode(address, 'char16_t', -1)
    freeMemory(address)
    return id
  }

  return {
    createDeviceList,
    readId,
    query: method(0, 'QueryInterface', 'const void *interface', '_Out_ void **object'),
    release: method(2, 'Release'),
    // IMMDeviceEnumerator
    listDevices: method(
      3,
      'EnumAudioEndpoints',
      'uint32_t direction',
      'uint32_t states',
      '_Out_ void **devices',
    ),
    getDefaultDevice: method(
      4,
      'GetDefaultAudioEndpoint',
      'uint32_t direction',
      'uint32_t role',
      '_Out_ void **device',
    ),
    openDevice: method(5, 'GetDevice', 'const char16_t *id', '_Out_ void **device'),
    // IMMDeviceCollection
    countDevices: method(3, 'GetCount', '_Out_ uint32_t *count'),
    getDevice: method(4, 'Item', 'uint32_t index', '_Out_ void **device'),
    // IMMDevice
    activate: method(
      3,
      'Activate',
      'const void *interface',
      'uint32_t context',
      'void *options',
      '_Out_ void **object',
    ),
    // IAudioSessionManager2 and what it leads to
    listSessions: method(5, 'GetSessionEnumerator', '_Out_ void **sessions'),
    countSessions: method(3, 'GetSessionCount', '_Out_ int32_t *count'),
    getSession: method(4, 'GetSession', 'int32_t index', '_Out_ void **session'),
    getState: method(3, 'GetState', '_Out_ uint32_t *state'),
    getProcess: method(14, 'GetProcessId', '_Out_ uint32_t *process'),
    // IAudioClient
    initialize: method(
      3,
      'Initialize',
      'uint32_t mode',
      'uint32_t flags',
      'int64_t buffer',
      'int64_t period',
      'const WAVEFORMATEX *format',
      'const void *session',
    ),
    start: method(10, 'Start'),
    getService: method(14, 'GetService', 'const void *interface', '_Out_ void **service'),
    // IAudioCaptureClient
    getBuffer: method(
      3,
      'GetBuffer',
      '_Out_ void **data',
      '_Out_ uint32_t *length',
      '_Out_ uint32_t *flags',
      'void *position',
      '_Out_ uint64_t *time',
    ),
    releaseBuffer: method(4, 'ReleaseBuffer', 'uint32_t length'),
    getNextLength: method(5, 'GetNextPacketSize', '_Out_ uint32_t *length'),
    // IAudioRenderClient. Koffi knows the functions by their names, so these need other ones.
    getRoom: method(3, 'GetBuffer_Render', 'uint32_t length', '_Out_ void **data'),
    handOver: method(4, 'ReleaseBuffer_Render', 'uint32_t length', 'uint32_t flags'),
  }
}
