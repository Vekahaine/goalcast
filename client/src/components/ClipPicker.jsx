import { useEffect, useRef, useState } from 'react'
import { BroadcastEngine } from '../engine/renderer.js'
import { SCENARIO_ICONS, SCENARIO_IDS, buildScenario } from '../engine/scenarios.js'
import { randomSeed } from '../lib/rng.js'
import { useI18n } from '../lib/i18n.jsx'

const MAX_LEN = 15

const thumbCache = new Map()

function useThumbnails() {
  const [thumbs, setThumbs] = useState(() => Object.fromEntries(thumbCache))
  useEffect(() => {
    if (thumbCache.size === SCENARIO_IDS.length) return
    let cancelled = false
    const canvas = document.createElement('canvas')
    const engine = new BroadcastEngine(canvas)
    const small = document.createElement('canvas')
    small.width = 384
    small.height = 216
    const sg = small.getContext('2d')
    const run = async () => {
      await engine.ready()
      for (const id of SCENARIO_IDS) {
        if (cancelled) return
        if (thumbCache.has(id)) continue
        const sc = buildScenario(id, 4242)
        engine.setScenario(sc)
        engine.render(Math.max(0, sc.climax - 0.35), { hud: false })
        sg.drawImage(canvas, 0, 0, small.width, small.height)
        thumbCache.set(id, small.toDataURL('image/jpeg', 0.78))
        setThumbs(Object.fromEntries(thumbCache))
        await new Promise((r) => setTimeout(r, 0))
      }
    }
    run()
    return () => {
      cancelled = true
    }
  }, [])
  return thumbs
}

function VideoTrimmer({ file, onCancel, onConfirm, busy, error }) {
  const { t } = useI18n()
  const [url] = useState(() => URL.createObjectURL(file))
  const [dur, setDur] = useState(0)
  const [start, setStart] = useState(0)
  const [err, setErr] = useState('')
  const vRef = useRef(null)

  useEffect(() => () => URL.revokeObjectURL(url), [url])

  const len = Math.max(0, Math.min(MAX_LEN, dur - start))

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur flex items-center justify-center p-4">
      <div className="w-full max-w-2xl rounded-2xl border border-pitch-600 bg-pitch-700 p-5 space-y-4">
        <h3 className="font-display font-extrabold text-2xl tracking-widest text-gold">{t('clip.trimTitle')}</h3>
        <video
          ref={vRef}
          src={url}
          className="w-full aspect-video bg-black rounded-lg"
          controls
          playsInline
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration
            if (!Number.isFinite(d) || d < 2) setErr(t('clip.tooShort'))
            setDur(Number.isFinite(d) ? d : MAX_LEN)
          }}
          onError={() => setErr(t('clip.videoError'))}
        />
        {dur > 0 && (
          <div className="space-y-1">
            <label className="text-sm text-gray-300 flex justify-between">
              <span>
                {t('clip.trimStart')} : {start.toFixed(1)} s
              </span>
              <span className="text-neon">{t('clip.trimLen', { s: len.toFixed(1) })}</span>
            </label>
            <input
              type="range"
              min="0"
              max={Math.max(0, dur - 2)}
              step="0.1"
              value={start}
              onChange={(e) => {
                const v = Number(e.target.value)
                setStart(v)
                if (vRef.current) vRef.current.currentTime = v
              }}
              className="w-full accent-neon"
            />
          </div>
        )}
        {(err || error) && <p className="text-red-300 text-sm">{err || error}</p>}
        {busy && <p className="text-gold animate-pulse text-sm">{t('clip.uploading')}</p>}
        <div className="flex justify-end gap-3">
          <button type="button" className="btn-secondary" onClick={onCancel} disabled={busy}>
            {t('clip.cancel')}
          </button>
          <button
            type="button"
            className="btn-primary"
            disabled={busy || !!err || len < 2}
            onClick={() => onConfirm({ start: Math.round(start * 10) / 10, duration: Math.round(len * 10) / 10 })}
          >
            {t('clip.use')}
          </button>
        </div>
      </div>
    </div>
  )
}

/**
 * onPick(clip) avec clip = { kind:'scenario', scenarioId, seed, duration } | { kind:'video', url, start, duration, name }
 * uploadVideo(file) => Promise<url> (multijoueur) ; absent en solo (URL locale).
 */
export default function ClipPicker({ onPick, uploadVideo }) {
  const { t } = useI18n()
  const thumbs = useThumbnails()
  const [file, setFile] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const inputRef = useRef(null)

  const pickScenario = (id) => {
    const seed = randomSeed()
    const sc = buildScenario(id, seed)
    onPick({ kind: 'scenario', scenarioId: id, seed, duration: Math.round(sc.duration * 1000) / 1000 })
  }

  const confirmVideo = async ({ start, duration }) => {
    setError('')
    try {
      let url
      if (uploadVideo) {
        setBusy(true)
        url = await uploadVideo(file)
      } else {
        url = URL.createObjectURL(file)
      }
      onPick({ kind: 'video', url, start, duration, name: file.name, local: !uploadVideo })
      setFile(null)
    } catch (e) {
      setError(t('clip.uploadError', { msg: e?.message ?? 'error' }))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-end justify-between gap-2">
        <h2 className="font-display font-extrabold text-2xl tracking-widest">{t('clip.title')}</h2>
        <span className="text-xs text-gray-400">{t('clip.variants')}</span>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
        {SCENARIO_IDS.map((id) => {
          const outcome = buildScenarioOutcome(id)
          return (
            <button
              key={id}
              type="button"
              onClick={() => pickScenario(id)}
              className="group relative overflow-hidden rounded-xl border border-pitch-600 bg-pitch-800 text-left transition hover:border-neon hover:-translate-y-0.5 hover:shadow-neon focus:outline-none focus-visible:ring-2 focus-visible:ring-neon"
            >
              <div className="aspect-video bg-pitch-600 overflow-hidden">
                {thumbs[id] ? (
                  <img src={thumbs[id]} alt="" className="w-full h-full object-cover transition group-hover:scale-105" />
                ) : (
                  <div className="w-full h-full animate-pulse bg-gradient-to-br from-pitch-600 to-pitch-700" />
                )}
              </div>
              <span className="absolute top-2 left-2 text-2xl drop-shadow">{SCENARIO_ICONS[id]}</span>
              <span
                className={`absolute top-2 right-2 font-display font-bold text-xs px-2 py-0.5 rounded ${
                  outcome === 'goal' ? 'bg-gold text-pitch' : outcome === 'card' ? 'bg-live text-white' : 'bg-pitch text-neon'
                }`}
              >
                {t(`clip.outcome.${outcome}`)}
              </span>
              <div className="p-2.5">
                <p className="font-display font-bold leading-tight text-[15px]">{t(`clip.${id}`)}</p>
              </div>
            </button>
          )
        })}
        <button
          type="button"
          onClick={() => pickScenario(SCENARIO_IDS[Math.floor(Math.random() * SCENARIO_IDS.length)])}
          className="rounded-xl border-2 border-dashed border-gold/60 bg-gold/5 p-4 text-left transition hover:bg-gold/15 hover:border-gold flex flex-col justify-center"
        >
          <span className="text-3xl">🎲</span>
          <span className="font-display font-extrabold text-gold text-lg tracking-wider">{t('clip.random')}</span>
          <span className="text-xs text-gray-400">{t('clip.randomDesc')}</span>
        </button>
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="rounded-xl border-2 border-dashed border-neon/60 bg-neon/5 p-4 text-left transition hover:bg-neon/15 hover:border-neon flex flex-col justify-center"
        >
          <span className="text-3xl">📼</span>
          <span className="font-display font-extrabold text-neon text-lg tracking-wider">{t('clip.import')}</span>
          <span className="text-xs text-gray-400">{t('clip.importDesc')}</span>
        </button>
        <input
          ref={inputRef}
          type="file"
          accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) {
              setError('')
              setFile(f)
            }
          }}
        />
      </div>
      {file && <VideoTrimmer file={file} busy={busy} error={error} onCancel={() => setFile(null)} onConfirm={confirmVideo} />}
    </div>
  )
}

const outcomeCache = {}
function buildScenarioOutcome(id) {
  if (!outcomeCache[id]) outcomeCache[id] = buildScenario(id, 4242).outcome
  return outcomeCache[id]
}
