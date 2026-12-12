import { useEffect, useRef, useState } from 'react'
import { StageController } from '../stage/StageController.js'
import { useI18n } from '../lib/i18n.jsx'
import VuMeter from './VuMeter.jsx'

/**
 * Écran de diffusion.
 * - mode "record"   : compte à rebours, enregistrement micro (+ export vidéo si exportVideo)
 * - mode "playback" : rediffusion d'une prise (voice = Promise<AudioBuffer>)
 * startAt : Date.now() local du départ (multijoueur). Si manualStart, un bouton "À L'ANTENNE" est affiché.
 */
export default function Stage({
  clip,
  mode = 'record',
  commentator,
  fx = 'clean',
  monitor = false,
  exportVideo = false,
  voice = null,
  startAt = null,
  manualStart = false,
  onReady,
  onDone,
  onPhase,
  intro = null,
  overlay = null
}) {
  const { t, canvasStrings } = useI18n()
  const canvasRef = useRef(null)
  const ctrlRef = useRef(null)
  const cbRef = useRef({ onReady, onDone, onPhase })
  cbRef.current = { onReady, onDone, onPhase }
  const [phase, setPhase] = useState('loading')
  const [count, setCount] = useState(null)
  const [hint, setHint] = useState(null)
  const [error, setError] = useState('')
  const [warn, setWarn] = useState('')
  const [analyser, setAnalyser] = useState(null)
  const [progress, setProgress] = useState(0)
  const [ducking, setDucking] = useState(false)

  useEffect(() => {
    const ctrl = new StageController(canvasRef.current, {
      clip,
      mode,
      commentator,
      fx,
      monitor,
      exportVideo,
      voice,
      strings: canvasStrings
    })
    ctrlRef.current = ctrl
    ctrl
      .on('phase', (p) => {
        setPhase(p)
        cbRef.current.onPhase?.(p)
      })
      .on('count', (n) => setCount(n))
      .on('hint', (h) => setHint(h))
      .on('analyser', (a) => setAnalyser(a))
      .on('duck', (d) => setDucking(d))
      .on('time', ({ t: tt, duration }) => setProgress(Math.min(1, tt / duration)))
      .on('warn', (w) => setWarn(w))
      .on('error', (e) => setError(e))
      .on('done', (r) => cbRef.current.onDone?.(r))
    ctrl
      .load()
      .then(() => {
        if (!ctrl.destroyed) cbRef.current.onReady?.()
      })
      .catch((e) => setError(e?.message === 'video_error' || e?.message === 'video_timeout' ? 'video' : 'audio'))
    return () => ctrl.destroy()
    // Le contrôleur est recréé seulement si l'extrait change (clé de remontage côté parent).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (startAt != null && phase === 'idle') ctrlRef.current?.start(startAt)
  }, [startAt, phase])

  useEffect(() => {
    if (count === 0) {
      const id = setTimeout(() => setCount(null), 1100)
      return () => clearTimeout(id)
    }
  }, [count])

  const live = phase === 'live'
  const rec = mode === 'record'
  const hintText = hint ? t(`stage.${hint}`) : ''
  const errText =
    error === 'no_mic' ? t('stage.noMic') : error === 'video' ? t('clip.videoError') : error ? t('stage.audioError') : ''
  const warnText = warn === 'voice_missing' ? t('stage.voiceMissing') : warn === 'video_play' ? t('stage.videoPlay') : ''

  return (
    <div className="space-y-3">
      <div className="relative rounded-xl overflow-hidden border border-pitch-600 bg-black shadow-2xl aspect-video select-none">
        <canvas ref={canvasRef} className="w-full h-full block" />

        {/* indicateur REC (DOM, en plus de celui dessiné dans l'image) */}
        {rec && (live || phase === 'countdown') && (
          <div className="absolute top-3 right-3 sm:hidden flex items-center gap-1.5 bg-black/70 rounded px-2 py-1">
            <span className={`w-2.5 h-2.5 rounded-full bg-live ${live ? 'animate-rec' : 'opacity-40'}`} />
            <span className="font-display font-bold text-sm">{t('stage.recLabel')}</span>
          </div>
        )}

        {phase === 'loading' && !errText && (
          <div className="absolute inset-0 flex items-center justify-center bg-pitch/80">
            <p className="font-display text-xl tracking-widest animate-pulse">{t('stage.loading')}</p>
          </div>
        )}

        {(phase === 'idle' || (phase === 'countdown' && mode === 'playback')) && intro && <div className="absolute inset-0 flex items-center justify-center bg-black/55">{intro}</div>}

        {phase === 'idle' && manualStart && !errText && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/45 gap-3">
            <button
              type="button"
              onClick={() => ctrlRef.current?.start(Date.now())}
              className="group flex items-center gap-3 bg-live hover:bg-red-500 text-white font-display font-black italic text-3xl sm:text-4xl tracking-wider px-8 py-4 rounded-xl shadow-[0_0_40px_rgba(255,23,68,0.55)] transition hover:scale-105"
            >
              <span className="w-4 h-4 rounded-full bg-white animate-rec" />
              {t('stage.start')}
            </button>
            <p className="text-sm text-gray-300">{t('stage.startHint')}</p>
          </div>
        )}

        {count != null && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <div key={count} className="animate-countdown text-center">
              {count > 0 ? (
                <span className="font-display font-black italic text-[9rem] sm:text-[12rem] leading-none text-white drop-shadow-[0_0_30px_rgba(0,230,118,0.9)]">
                  {count}
                </span>
              ) : (
                <span className="inline-flex items-center gap-4 bg-live px-8 py-3 rounded-lg font-display font-black italic text-5xl sm:text-7xl text-white shadow-[0_0_60px_rgba(255,23,68,0.8)]">
                  <span className="w-6 h-6 rounded-full bg-white animate-rec" />
                  {t('stage.onAir')}
                </span>
              )}
            </div>
          </div>
        )}

        {live && hintText && (
          <div className="absolute inset-x-0 top-[22%] flex justify-center pointer-events-none">
            <div
              key={hint}
              className={`animate-pop font-display font-black italic text-2xl sm:text-4xl px-6 py-2 rounded-lg tracking-wide shadow-2xl ${
                hint === 'saturation' ? 'bg-live text-white' : 'bg-gold text-pitch'
              }`}
            >
              {hintText}
            </div>
          </div>
        )}

        {phase === 'finishing' && rec && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/50">
            <p className="font-display text-2xl tracking-widest animate-pulse">{t('stage.finishing')}</p>
          </div>
        )}

        {errText && (
          <div className="absolute inset-0 flex items-center justify-center bg-pitch/90 p-6 text-center">
            <p className="text-red-300 font-semibold">{errText}</p>
          </div>
        )}

        {overlay}

        {(live || phase === 'finishing' || phase === 'done') && (
          <div className="absolute bottom-0 left-0 h-1 bg-neon/90 transition-[width] duration-100" style={{ width: `${progress * 100}%` }} />
        )}
      </div>

      {(phase === 'countdown' || live) && (
        <div className="flex items-center gap-3 rounded-lg bg-pitch-700/80 border border-pitch-600 px-3 py-2">
          <div className="flex-1 min-w-0">
            <VuMeter analyser={analyser} label={rec ? t('stage.vu') : t('stage.playbackLevel')} />
          </div>
          <span
            className={`font-display font-bold text-xs px-2 py-0.5 rounded tracking-wider whitespace-nowrap transition ${
              ducking ? 'bg-gold text-pitch' : 'bg-gray-800 text-gray-500'
            }`}
          >
            🔉 {t('stage.duck')}
          </span>
        </div>
      )}
      {warnText && <p className="text-amber-300 text-sm">{warnText}</p>}
    </div>
  )
}
