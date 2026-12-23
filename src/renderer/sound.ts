/**
 * Runs in a hidden window while a game is recorded, because a web page can listen
 * to everything the computer plays without any extra software. It mixes that with
 * the microphone and sends the result to the recorder.
 */

/** The recording should sound like the original. */
const UNCHANGED = { echoCancellation: false, noiseSuppression: false, autoGainControl: false }

const wanted = new URLSearchParams(location.search)
// Without a sink, the mix is not played back. TypeScript doesn't know this option yet.
const options = { sampleRate: 48_000, sinkId: { type: 'none' } } as AudioContextOptions
const context = new AudioContext(options)
await context.audioWorklet.addModule('sound-collector.js')
const collector = new AudioWorkletNode(context, 'sound-collector', {
  numberOfOutputs: 0,
  channelCount: 2,
  channelCountMode: 'explicit',
})
collector.port.onmessage = ({ data }) => window.soundBridge.send(data)

let streams: MediaStream[] = []
await listen()

// The sound may move to a headset that is plugged in during the game.
let timer: number | undefined
navigator.mediaDevices.addEventListener('devicechange', () => {
  clearTimeout(timer)
  timer = setTimeout(listen, 500)
})

async function listen(): Promise<void> {
  for (const track of streams.flatMap((stream) => stream.getTracks())) track.stop()
  streams = []
  if (wanted.has('game')) await add('the sound of the game', openGameSound)
  if (wanted.has('microphone')) await add('the microphone', openMicrophone)
}

/** Without one of its sources, a recording is still worth making. */
async function add(name: string, open: () => Promise<MediaStream>): Promise<void> {
  try {
    const stream = await open()
    streams.push(stream)
    context.createMediaStreamSource(stream).connect(collector)
  } catch (error) {
    window.soundBridge.reportProblem(`LitePulse can't record ${name}.`, `${error}`)
  }
}

/** Sound is only shared together with a picture, which is dropped right away. */
async function openGameSound(): Promise<MediaStream> {
  const stream = await navigator.mediaDevices.getDisplayMedia({ audio: UNCHANGED, video: true })
  for (const track of stream.getVideoTracks()) {
    track.stop()
    stream.removeTrack(track)
  }
  return stream
}

function openMicrophone(): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({ audio: UNCHANGED })
}
