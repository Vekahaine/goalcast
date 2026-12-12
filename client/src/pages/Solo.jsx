import { useEffect, useMemo, useState } from 'react'
import ClipPicker from '../components/ClipPicker.jsx'
import FxSelector from '../components/FxSelector.jsx'
import MicCheck from '../components/MicCheck.jsx'
import Stage from '../components/Stage.jsx'
import { useI18n } from '../lib/i18n.jsx'
import { downloadBlob, extFor, shareBlob, stamp } from '../lib/media.js'
import { useSettings } from '../lib/settings.jsx'

export default function Solo() {
  const { t } = useI18n()
  const s = useSettings()
  const [step, setStep] = useState('setup')
  const [clip, setClip] = useState(null)
  const [result, setResult] = useState(null)
  const [takeKey, setTakeKey] = useState(0)
  const [stagePhase, setStagePhase] = useState('loading')

  // Libère l'URL locale d'une vidéo importée quand on change d'extrait
  useEffect(() => {
    if (!clip?.local) return
    const url = clip.url
    return () => URL.revokeObjectURL(url)
  }, [clip])

  const pick = (c) => {
    setClip(c)
    setResult(null)
    setTakeKey((k) => k + 1)
    setStep('studio')
  }

  const name = s.name.trim() || 'Anonyme'
  const busy = stagePhase === 'countdown' || stagePhase === 'live' || stagePhase === 'finishing'

  return (
    <div className="max-w-7xl mx-auto px-4 py-6">
      {step === 'setup' && (
        <div className="grid lg:grid-cols-[380px_1fr] gap-6">
          <div className="space-y-4">
            <h1 className="font-display font-black italic text-4xl text-neon">{t('solo.setupTitle')}</h1>
            <MicCheck />
          </div>
          <div>
            {!s.micOk && <p className="mb-3 text-gold text-sm font-semibold">⚠ {t('solo.micFirst')}</p>}
            <ClipPicker onPick={pick} />
          </div>
        </div>
      )}

      {step === 'studio' && clip && (
        <div className="grid lg:grid-cols-[1fr_320px] gap-6">
          <Stage
            key={takeKey}
            clip={clip}
            mode="record"
            commentator={name}
            fx={s.fx}
            monitor={s.monitor}
            exportVideo
            manualStart
            onPhase={setStagePhase}
            onDone={(r) => {
              setResult(r)
              setStep('result')
            }}
          />
          <aside className="space-y-4">
            <FxSelector value={s.fx} onChange={s.setFx} disabled={busy} compact />
            <p className="text-xs text-gray-400">{t('solo.fxNext')}</p>
            <button type="button" className="btn-secondary w-full" disabled={busy} onClick={() => setStep('setup')}>
              ← {t('solo.change')}
            </button>
            <p className="text-xs text-gray-500">{t('home.headphones')}</p>
          </aside>
        </div>
      )}

      {step === 'result' && result && (
        <SoloResult
          result={result}
          clip={clip}
          onRetake={() => {
            setResult(null)
            setTakeKey((k) => k + 1)
            setStep('studio')
          }}
          onNew={() => setStep('setup')}
        />
      )}
    </div>
  )
}

function SoloResult({ result, clip, onRetake, onNew }) {
  const { t } = useI18n()
  const [shareError, setShareError] = useState('')
  const mainBlob = result.mixBlob ?? result.mixAudioBlob ?? result.voiceBlob
  const url = useMemo(() => (mainBlob ? URL.createObjectURL(mainBlob) : null), [mainBlob])
  useEffect(() => () => url && URL.revokeObjectURL(url), [url])
  const isVideo = !!result.mixBlob
  const base = `goalcast-${clip.kind === 'scenario' ? clip.scenarioId : 'clip'}-${stamp()}`
  const canShare = typeof navigator !== 'undefined' && !!navigator.canShare

  return (
    <div className="max-w-4xl mx-auto space-y-5">
      <h1 className="font-display font-black italic text-4xl text-gold">{t('solo.resultTitle')}</h1>
      {result.error && <p className="text-red-300">{t('solo.recordError', { msg: result.error })}</p>}
      {url &&
        (isVideo ? (
          <video src={url} controls autoPlay playsInline className="w-full aspect-video rounded-xl border border-pitch-600 bg-black" />
        ) : (
          <div className="rounded-xl border border-pitch-600 bg-pitch-700 p-6">
            <p className="text-amber-300 text-sm mb-3">{t('solo.noExport')}</p>
            <audio src={url} controls autoPlay className="w-full" />
          </div>
        ))}
      <div className="flex flex-wrap gap-3">
        {result.mixBlob && (
          <button type="button" className="btn-primary" onClick={() => downloadBlob(result.mixBlob, `${base}.${extFor(result.mixBlob.type)}`)}>
            ⬇ {t('solo.dlVideo', { ext: extFor(result.mixBlob.type) })}
          </button>
        )}
        {(result.mixAudioBlob ?? result.voiceBlob) && (
          <button
            type="button"
            className="btn-secondary"
            onClick={() => {
              const b = result.mixAudioBlob ?? result.voiceBlob
              downloadBlob(b, `${base}.${extFor(b.type)}`)
            }}
          >
            🎧 {t('solo.dlAudio', { ext: extFor((result.mixAudioBlob ?? result.voiceBlob).type) })}
          </button>
        )}
        {canShare && mainBlob && (
          <button
            type="button"
            className="btn-secondary"
            onClick={async () => {
              setShareError('')
              try {
                const ok = await shareBlob(mainBlob, `${base}.${extFor(mainBlob.type)}`, 'GOALCAST')
                if (!ok) downloadBlob(mainBlob, `${base}.${extFor(mainBlob.type)}`)
              } catch (e) {
                if (e?.name !== 'AbortError') setShareError(e?.message ?? 'share')
              }
            }}
          >
            📤 {t('solo.share')}
          </button>
        )}
        <span className="flex-1" />
        <button type="button" className="btn-secondary" onClick={onRetake}>
          🔁 {t('solo.retake')}
        </button>
        <button type="button" className="btn-secondary" onClick={onNew}>
          🎲 {t('solo.newClip')}
        </button>
      </div>
      {shareError && <p className="text-red-300 text-sm">{shareError}</p>}
    </div>
  )
}
