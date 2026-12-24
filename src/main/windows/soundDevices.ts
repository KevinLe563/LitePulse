import koffi from 'koffi'
import { now } from '../clock.ts'
import { AUDIO_CHANNELS, AUDIO_RATE } from '../ffmpeg/capture.ts'
import type { SoundDevice, SoundDevices } from '../recording/computerSound.ts'

const OUTPUT = 0
const FOR_GAMES = 0
const CONNECTED = 0x1
const EXPIRED = 2

const ANY_CONTEXT = 0x17
const SHARED = 0
/** Hear what is played, and turn it into our format. */
const LISTEN = 0x2_0000 + 0x8000_0000 + 0x800_0000
/** How much sound Windows keeps while the app is too busy to take it. In units of 100 ns. */
const BUFFER = 5 * 10_000_000

const IS_SILENT = 0x2
const HAS_NO_TIME = 0x4

/**
 * Listens to speakers and headphones through Windows, which also tells when exactly each
 * piece of sound is played. The game doesn't notice any of this.
 */
export function createSoundDevices(): SoundDevices {
  const audio = loadAudioApi()

  function find(gameProcess: number): string[] {
    using objects = new DisposableStack()
    const keep = (object: unknown) => objects.adopt(object, audio.release)

    const list = keep(audio.createDeviceList())
    const ids = [audio.readId(keep(ask(audio.getDefaultDevice, list, OUTPUT, FOR_GAMES)))]
    const devices = keep(ask(audio.listDevices, list, OUTPUT, CONNECTED))
    for (let i = 0; i < ask<number>(audio.countDevices, devices); i++) {
      const device = keep(ask(audio.getDevice, devices, i))
      const id = audio.readId(device)
      if (ids.includes(id)) continue
      try {
        if (isUsedBy(gameProcess, device)) ids.push(id)
      } catch {
        // It may have been unplugged just now.
      }
    }
    return ids
  }

  /** Goes by the same list as the volume mixer of Windows. */
  function isUsedBy(process: number, device: unknown): boolean {
    using objects = new DisposableStack()
    const keep = (object: unknown) => objects.adopt(object, audio.release)

    const manager = keep(ask(audio.activate, device, SESSION_MANAGER, ANY_CONTEXT, null))
    const sessions = keep(ask(audio.listSessions, manager))
    for (let i = 0; i < ask<number>(audio.countSessions, sessions); i++) {
      const session = keep(ask(audio.query, keep(ask(audio.getSession, sessions, i)), SESSION))
      if (ask(audio.getProcess, session) !== process) continue
      if (ask(audio.getState, session) !== EXPIRED) return true
    }
    return false
  }

  function open(id: string): SoundDevice {
    using objects = new DisposableStack()
    const keep = (object: unknown) => objects.adopt(object, audio.release)

    const device = keep(ask(audio.openDevice, keep(audio.createDeviceList()), id))
    const client = keep(ask(audio.activate, device, AUDIO_CLIENT, ANY_CONTEXT, null))
    audio.initialize(client, SHARED, LISTEN, BUFFER, 0, FORMAT, null)
    const sound = keep(ask(audio.getService, client, CAPTURE_CLIENT))
    audio.start(client)
    const kept = objects.move()

    let end = now()
    function* read() {
      while (ask<number>(audio.getNextLength, sound) > 0) {
        const [data, length, flags, time] = [[null], [0], [0], [0]]
        audio.getBuffer(sound, data, length, flags, null, time)
        const samples = AUDIO_CHANNELS * length[0]
        const isSilent = flags[0] & IS_SILENT
        const pcm = isSilent ? new Int16Array(samples) : koffi.decode(data[0], 'int16_t', samples)
        audio.releaseBuffer(sound, length[0])
        const heardAt = flags[0] & HAS_NO_TIME ? end : time[0] / 1e7
        end = heardAt + length[0] / AUDIO_RATE
        yield { pcm, heardAt }
      }
    }
    return { read, close: () => kept.dispose() }
  }

  return { find, open }
}

/** Calls a function of Windows that puts its answer into its last parameter. */
function ask<Answer = unknown>(method: Method, object: unknown, ...values: unknown[]): Answer {
  const answer = [null]
  method(object, ...values, answer)
  return answer[0] as Answer
}

type Method = (object: unknown, ...values: unknown[]) => void

const FORMAT = {
  wFormatTag: 1,
  nChannels: AUDIO_CHANNELS,
  nSamplesPerSec: AUDIO_RATE,
  nAvgBytesPerSec: 2 * AUDIO_CHANNELS * AUDIO_RATE,
  nBlockAlign: 2 * AUDIO_CHANNELS,
  wBitsPerSample: 16,
  cbSize: 0,
}

const DEVICE_LIST = {
  type: guid('BCDE0395-E52F-467C-8E3D-C4579291692E'),
  interface: guid('A95664D2-9614-4F35-A746-DE8DB63617E6'),
}
const SESSION_MANAGER = guid('77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F')
const SESSION = guid('BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D')
const AUDIO_CLIENT = guid('1CB9AD4C-DBFA-4C32-B178-C2F568A703B2')
const CAPTURE_CLIENT = guid('C8ADBD64-E71E-48A0-A4DE-185C395CD317')

/** The bytes of an ID, in the order that Windows wants. */
function guid(text: string): Uint8Array {
  const bytes = Buffer.from(text.replaceAll('-', ''), 'hex')
  bytes.subarray(0, 4).reverse()
  bytes.subarray(4, 6).reverse()
  bytes.subarray(6, 8).reverse()
  return bytes
}

/** The parts of Windows that have to do with sound. */
function loadAudioApi() {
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
  }
}
