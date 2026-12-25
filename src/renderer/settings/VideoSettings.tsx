import { bytesPerHour } from '../../shared/quality.ts'
import { Select } from '../components/Select.tsx'
import { formatSize } from '../format.ts'
import { call, useAppState, useUpdateSettings } from '../state.tsx'
import { Group, Row, SwitchRow } from './fields.tsx'
import { SoundSources } from './SoundSources.tsx'

export function VideoSettings() {
  const { settings, encoder, soundProblems } = useAppState()
  const update = useUpdateSettings()
  const microphone = settings.recordMicrophone ? soundProblems.microphone : undefined
  return (
    <>
      <Group title="Video">
        <Row title="Quality" hint={`About ${formatSize(bytesPerHour(settings))} per hour`}>
          <Select
            label="Quality"
            value={settings.quality}
            options={[
              { value: 'small', name: 'Low' },
              { value: 'balanced', name: 'Medium' },
              { value: 'high', name: 'High' },
            ]}
            onChange={(quality) => update({ quality })}
          />
        </Row>
        <Row title="Max resolution">
          <Select
            label="Max resolution"
            value={settings.maxHeight}
            options={[
              { value: 720, name: '720p' },
              { value: 1080, name: '1080p' },
              { value: 1440, name: '1440p' },
              { value: 2160, name: '4K' },
            ]}
            onChange={(maxHeight) => update({ maxHeight })}
          />
        </Row>
        <Row title="Frame rate">
          <Select
            label="Frame rate"
            value={settings.fps}
            options={[
              { value: 30, name: '30 fps' },
              { value: 60, name: '60 fps' },
              { value: 120, name: '120 fps' },
            ]}
            onChange={(fps) => update({ fps })}
          />
        </Row>
        <Row
          title="Capture"
          hint={
            settings.captureMethod === 'screen'
              ? 'Also records anything on top of the game'
              : 'Try another one if recordings are black or choppy'
          }
        >
          <Select
            label="Capture"
            value={settings.captureMethod}
            options={[
              { value: 'auto', name: 'Auto' },
              { value: 'window', name: 'Game only' },
              { value: 'screen', name: 'Whole screen' },
            ]}
            onChange={(captureMethod) => update({ captureMethod })}
          />
        </Row>
        {encoder && (
          <Row
            title="Encoder"
            hint={
              encoder.isHardware
                ? 'Runs on your graphics card, so games stay smooth'
                : 'No supported graphics card found. Games may run slower.'
            }
          >
            <span className="quiet">{encoder.isHardware ? encoder.name : 'CPU'}</span>
          </Row>
        )}
      </Group>
      <Group title="Audio">
        <SwitchRow
          title="Computer audio"
          hint="Your game, voice chat and other apps"
          value={settings.recordSound}
          onChange={(recordSound) => update({ recordSound })}
        />
        <SwitchRow
          title="Microphone"
          hint={microphone?.message}
          action={
            microphone?.isBlocked && (
              <button
                type="button"
                className="button"
                onClick={() => call('openMicrophoneSettings')}
              >
                Allow in Windows
              </button>
            )
          }
          value={settings.recordMicrophone}
          onChange={(recordMicrophone) => update({ recordMicrophone })}
        />
      </Group>
      {settings.recordSound && <SoundSources />}
    </>
  )
}
