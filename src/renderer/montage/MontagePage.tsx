import { ArrowLeft, AudioLines, Music, Scissors, Undo2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { GAMES } from '../../shared/games.ts'
import type { Video } from '../../shared/library.ts'
import { cutToAction, matchToMusic } from '../../shared/match.ts'
import { EMPTY_MONTAGE, MAX_PARTS, type Montage, type Pace } from '../../shared/montage.ts'
import { BetaTag } from '../components/BetaTag.tsx'
import { showToast } from '../components/toasts.tsx'
import layout from '../editor/EditorPage.module.css'
import { Player, toggleFullscreen } from '../editor/Player.tsx'
import { lengthOf } from '../editor/parts.ts'
import { SaveBar } from '../editor/SaveBar.tsx'
import { useHistory } from '../editor/useHistory.ts'
import { useKeys } from '../editor/useKeys.ts'
import { call, useAppState } from '../state.tsx'
import { ClipPicker } from './ClipPicker.tsx'
import styles from './MontagePage.module.css'
import { MontageTimeline } from './MontageTimeline.tsx'
import { PaceChoice } from './PaceChoice.tsx'
import { placeSong, shotAt, shotsOf } from './shots.ts'
import { type Peek, useMontagePlayer } from './useMontagePlayer.ts'
import { useSong } from './useSong.ts'
import { useStable } from './useStable.ts'
import { VolumeSlider } from './VolumeSlider.tsx'

interface MontagePageProps {
  /** What the montage has in it to begin with. */
  initial: Montage
  onOpen: (id: string) => void
  onClose: () => void
}

/** Puts clips behind each other, with a song in the background. */
export function MontagePage({ initial, onOpen, onClose }: MontagePageProps) {
  const { videos, settings } = useAppState()
  const clips = useMemo(() => videos.filter((video) => video.kind === 'clip'), [videos])
  const byId = useMemo(() => new Map(clips.map((clip) => [clip.id, clip])), [clips])
  const edit = useHistory(initial)
  const change = useCallback(
    (changes: Partial<Montage>, isDone?: boolean) =>
      edit.change((montage) => ({ ...montage, ...changes }), isDone),
    [edit.change],
  )

  // Clips can be deleted at any time to free up space.
  const existing = ({ parts }: Montage) => parts.filter(({ videoId }) => byId.has(videoId))
  const parts = useStable(existing(edit.value))
  const settledParts = useStable(existing(edit.settled))
  const chosen = useMemo(() => parts.map(({ videoId }) => videoId), [parts])
  const { clipVolume, musicVolume } = edit.value
  const length = lengthOf(parts)
  const file = edit.value.music?.file
  const song = useSong(file, () => change({ music: undefined }))
  const songStart = placeSong(edit.value.music?.start ?? 0, song?.duration ?? 0, length)
  const music = file === undefined ? undefined : { ...edit.value.music, file, start: songStart }

  /** Once the player changes something themselves, the clips can be matched again. */
  const changeParts = useCallback(
    (parts: Montage['parts'], isDone?: boolean) => change({ parts, pace: undefined }, isDone),
    [change],
  )
  const hasBeat = song !== undefined && song.beats.length > 0
  const hasKills = parts.some(({ videoId, start, end }) =>
    byId.get(videoId)?.events.some(({ kind, time }) => {
      return kind === 'kill' && time >= start && time <= end
    }),
  )
  const canMatch = parts.length > 0 && (!file || song) && (hasBeat || hasKills)

  const [peek, setPeek] = useState<Peek>()
  const sound = { clipVolume, musicVolume, song, songStart }
  const player = useMontagePlayer(settledParts, sound, peek)
  const { position, duration, isPlaying, seek } = player
  const frame = useRef<HTMLDivElement>(null)

  // Whatever has been saved is done, so the next montage starts from scratch.
  const [saved, setSaved] = useState<Montage>()
  useEffect(() => {
    void call('updateMontage', edit.settled === saved ? EMPTY_MONTAGE : edit.settled)
  }, [edit.settled, saved])

  const toggle = useCallback(
    (clip: Video) => {
      const rest = parts.filter(({ videoId }) => videoId !== clip.id)
      if (rest.length < parts.length) changeParts(rest)
      else if (parts.length === MAX_PARTS) showToast(TOO_MANY)
      else changeParts([...parts, { videoId: clip.id, start: 0, end: clip.duration }])
    },
    [parts, changeParts],
  )
  // It takes a moment to find out when the kills are exactly, so that begins right away.
  useEffect(() => {
    if (chosen.length > 0) void window.litepulse.call('timeKills', chosen).catch(() => {})
  }, [chosen])
  /** Cuts the clips to the music, or only to what happens in them. */
  const [isMatching, setIsMatching] = useState(false)
  const [lastPace, setLastPace] = useState<Pace>('normal')
  const match = async (pace: Pace) => {
    setIsMatching(true)
    const known = await call('timeKills', chosen)
    setIsMatching(false)
    if (!known) return
    setLastPace(pace)
    player.pause()
    seek(0)
    edit.change((montage) => {
      const scenes = existing(montage).flatMap((part) => {
        const clip = byId.get(part.videoId)
        const events = known[part.videoId] ?? clip?.events
        return clip && events ? [{ part, duration: clip.duration, events }] : []
      })
      const { music, isArranged } = montage
      // The player may have changed something in the meantime.
      if (scenes.length === 0 || music?.file !== file) return montage
      if (!music || !song || !hasBeat) return { ...montage, pace, parts: cutToAction(scenes, pace) }
      const placed = music.isPlaced ? music.start : undefined
      const matched = matchToMusic(scenes, pace, song, { isArranged, songStart: placed })
      return {
        ...montage,
        ...{ pace, parts: matched.parts, music: { ...music, start: matched.songStart } },
      }
    })
  }
  const addMusic = async () => {
    const file = await call('chooseSong')
    if (file) change({ music: { file, start: 0 }, pace: undefined })
  }
  const removeCurrent = () => {
    const current = shotAt(shotsOf(parts), position.get())
    if (parts.length > 0) changeParts(parts.toSpliced(current, 1))
  }
  const jump = (seconds: number) => seek(Math.max(0, Math.min(duration, position.get() + seconds)))
  useKeys({
    ' ': player.toggle,
    ArrowLeft: () => jump(-5),
    ArrowRight: () => jump(5),
    'shift+ArrowLeft': () => jump(-10),
    'shift+ArrowRight': () => jump(10),
    ',': () => jump(-1 / settings.fps),
    '.': () => jump(1 / settings.fps),
    Delete: removeCurrent,
    Backspace: removeCurrent,
    f: () => toggleFullscreen(frame),
    'ctrl+z': edit.undo,
    'ctrl+y': edit.redo,
    Escape: () => (document.fullscreenElement ? toggleFullscreen(frame) : onClose()),
  })

  const save = async (title: string) => {
    player.pause()
    const montage = edit.settled
    const id = await call('saveMontage', { ...montage, title, parts: settledParts, music })
    if (!id) return
    setSaved(montage)
    showToast(`Saved “${title}”`, { label: 'Open', run: () => onOpen(id) })
  }

  return (
    <div className={layout.editor}>
      <header className={layout.header}>
        <button
          type="button"
          className="button plain icon"
          title="Back"
          aria-label="Back"
          onClick={onClose}
        >
          <ArrowLeft size={16} />
        </button>
        <h2>New montage</h2>
        <BetaTag />
        <span className={layout.spacer} />
        {(parts.length > 0 || music) && (
          <button type="button" className="button plain" onClick={() => change(EMPTY_MONTAGE)}>
            Start over
          </button>
        )}
      </header>

      <div className={layout.stage} data-panel="true">
        <Player frame={frame} player={player} duration={duration}>
          <div className={styles.videos}>
            {[player.first, player.second].map((ref, index) => (
              // biome-ignore lint/a11y/useMediaCaption: Recordings of games have no captions.
              // biome-ignore lint/suspicious/noArrayIndexKey: These two are always the same.
              <video key={index} ref={ref} preload="auto" disablePictureInPicture />
            ))}
          </div>
          {/* biome-ignore lint/a11y/useMediaCaption: Nobody has the lyrics. */}
          <audio ref={player.music} preload="auto" src={song && `media://song/${song.id}`} />
          {parts.length === 0 && <p className={styles.hint}>Pick the clips you want</p>}
        </Player>
        <ClipPicker clips={clips} chosen={chosen} onToggle={toggle} />
      </div>

      {parts.length > 0 && (
        <MontageTimeline
          parts={parts}
          clips={byId}
          music={music}
          song={song}
          position={position}
          isPlaying={isPlaying}
          onSeek={seek}
          onPeek={setPeek}
          pace={edit.value.pace}
          onPartsChange={changeParts}
          onArrange={(parts) => change({ parts, isArranged: true, pace: undefined })}
          onMusicChange={(music, isDone) => change({ music, pace: undefined }, isDone)}
        />
      )}

      {(parts.length > 0 || edit.undo) && (
        <footer className={layout.footer}>
          {parts.length > 0 && !music && (
            <button type="button" className="button" onClick={addMusic}>
              <Music size={16} />
              Add music
            </button>
          )}
          {parts.length > 0 && music && (
            <>
              <VolumeSlider
                label="Clips"
                value={clipVolume}
                onChange={(clipVolume, isDone) => change({ clipVolume }, isDone)}
              />
              <VolumeSlider
                label="Music"
                value={musicVolume}
                onChange={(musicVolume, isDone) => change({ musicVolume }, isDone)}
              />
            </>
          )}
          {canMatch && !edit.value.pace && (
            <button
              type="button"
              className="button"
              disabled={isMatching}
              onClick={() => match(lastPace)}
            >
              {hasBeat ? <AudioLines size={16} /> : <Scissors size={16} />}
              {isMatching ? 'One moment…' : hasBeat ? 'Match the music' : 'Trim to the action'}
            </button>
          )}
          {canMatch && edit.value.pace && (
            <PaceChoice pace={edit.value.pace} isDisabled={isMatching} onChange={match} />
          )}
          {edit.undo && (
            <button
              type="button"
              className="button plain icon"
              title="Undo (Ctrl+Z)"
              aria-label="Undo"
              onClick={edit.undo}
            >
              <Undo2 size={16} />
            </button>
          )}
          <span className={layout.spacer} />
          {parts.length > 0 && (
            <SaveBar
              kind="montage"
              suggestedTitle={titleFor(parts.map(({ videoId }) => byId.get(videoId)))}
              length={length}
              onSave={save}
            />
          )}
        </footer>
      )}
    </div>
  )
}

export const TOO_MANY = `A montage can have up to ${MAX_PARTS} clips`

/** "VALORANT montage", if all clips are from that game. */
function titleFor(clips: Array<Video | undefined>): string {
  const [game, ...others] = new Set(clips.map((clip) => clip?.game))
  return game && others.length === 0 ? `${GAMES[game].name} montage` : 'Montage'
}
