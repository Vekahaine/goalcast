import { useCallback, useEffect, useRef, useState } from 'react'
import { audio } from '../audio/audioEngine.js'
import { warmupStadium } from '../audio/stadium.js'
import { useI18n } from '../lib/i18n.jsx'
import { useSettings } from '../lib/settings.jsx'
import FxSelector from './FxSelector.jsx'
import VuMeter from './VuMeter.jsx'

/** Test micro visuel : permission, choix du périphérique, gain, vumètre, validation vocale, filtre. */
export default function MicCheck({ showFx = true, onOk }) {
  const { t } = useI18n()
  const s = useSettings()
  const [status, setStatus] = useState(() => (audio.mic ? 'granted' : audio.micSupported ? 'idle' : 'unsupported'))
  const [error, setError] = useState('')
  const [devices, setDevices] = useState([])
  const [analyser, setAnalyser] = useState(() => audio.mic?.analyser ?? null)
  const [previewFx, setPreviewFx] = useState(false)
  const okRef = useRef(s.micOk)
  const loudSince = useRef(null)

  const open = useCallback(
    async (deviceId) => {
      if (!audio.micSupported) {
        setStatus('unsupported')
        return
      }
      setStatus('pending')
      setError('')
      try {
        audio.ensure()
        const mic = await audio.openMic(deviceId || s.deviceId || undefined)
        audio.setMicGain(s.micGain)
        warmupStadium(audio.ctx)
        setAnalyser(mic.analyser)
        setStatus('granted')
        setDevices(await audio.listInputs())
      } catch (e) {
        if (e?.name === 'NotAllowedError' || e?.name === 'SecurityError') setStatus('denied')
        else {
          setStatus('error')
          setError(e?.message || e?.name || 'unknown')
        }
      }
    },
    [s.deviceId, s.micGain]
  )

  // Réouverture automatique si la permission a déjà été accordée
  useEffect(() => {
    if (audio.mic || !audio.micSupported || !navigator.permissions?.query) return
    navigator.permissions
      .query({ name: 'microphone' })
      .then((p) => {
        if (p.state === 'granted') open()
      })
      .catch(() => {})
  }, [open])

  useEffect(() => {
    if (audio.mic) audio.listInputs().then(setDevices)
    return audio.on((evt) => {
      if (evt === 'micended') {
        setStatus('error')
        setError(t('mic.lost'))
        setAnalyser(null)
        s.setMicOk(false)
      }
    })
  }, [s, t])

  // Validation : il faut parler/crier ~300 ms au-dessus du seuil
  useEffect(() => {
    if (!analyser) return
    const buf = new Float32Array(analyser.fftSize)
    const id = setInterval(() => {
      analyser.getFloatTimeDomainData(buf)
      let sum = 0
      for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i]
      const rms = Math.sqrt(sum / buf.length)
      const now = performance.now()
      if (rms > 0.03) {
        if (loudSince.current == null) loudSince.current = now
        if (now - loudSince.current > 300 && !okRef.current) {
          okRef.current = true
          s.setMicOk(true)
          onOk?.()
        }
      } else loudSince.current = null
    }, 60)
    return () => clearInterval(id)
  }, [analyser, s, onOk])

  useEffect(() => {
    okRef.current = s.micOk
  }, [s.micOk])

  useEffect(() => {
    if (previewFx && audio.mic) audio.setMonitor(true, s.fx)
    else audio.setMonitor(false)
  }, [previewFx, s.fx, analyser])

  useEffect(() => () => audio.setMonitor(false), [])

  const changeDevice = async (id) => {
    s.setDeviceId(id)
    okRef.current = false
    s.setMicOk(false)
    await open(id)
  }

  return (
    <div className="rounded-2xl border border-pitch-600 bg-pitch-700/80 p-4 space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="font-display font-extrabold tracking-widest text-lg flex items-center gap-2">
          <span className={`inline-block w-2.5 h-2.5 rounded-full ${s.micOk ? 'bg-neon shadow-neon' : 'bg-gray-600'}`} />
          {t('mic.title')}
        </h3>
        {s.micOk && (
          <span className="font-display font-bold text-sm text-pitch bg-neon rounded px-2 py-0.5 animate-pop">✓ {t('mic.ok')}</span>
        )}
      </div>

      {status === 'idle' && (
        <button type="button" onClick={() => open()} className="btn-primary w-full">
          🎤 {t('mic.allow')}
        </button>
      )}
      {status === 'pending' && <p className="text-gray-300 animate-pulse">{t('mic.pending')}</p>}
      {status === 'unsupported' && <p className="text-amber-300 text-sm">{t('mic.unsupported')}</p>}
      {(status === 'denied' || status === 'error') && (
        <div className="space-y-2">
          <p className="text-red-300 text-sm">{status === 'denied' ? t('mic.denied') : t('mic.error', { msg: error })}</p>
          <button type="button" onClick={() => open()} className="btn-secondary">
            {t('mic.retry')}
          </button>
        </div>
      )}

      {status === 'granted' && (
        <>
          <VuMeter analyser={analyser} label={t('stage.vu')} />
          {!s.micOk && <p className="text-center font-display font-bold text-gold tracking-wide animate-pulse">{t('mic.say')}</p>}
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="block text-xs text-gray-400">
              {t('mic.device')}
              <select
                value={audio.mic?.deviceId ?? s.deviceId}
                onChange={(e) => changeDevice(e.target.value)}
                className="mt-1 w-full bg-pitch-800 border border-pitch-600 rounded-lg px-2 py-1.5 text-sm text-white"
              >
                {devices.map((d, i) => (
                  <option key={d.deviceId || i} value={d.deviceId}>
                    {d.label || `Micro ${i + 1}`}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs text-gray-400">
              {t('mic.gain')} · {Math.round(s.micGain * 100)}%
              <input
                type="range"
                min="0.3"
                max="3"
                step="0.05"
                value={s.micGain}
                onChange={(e) => {
                  const v = Number(e.target.value)
                  s.setMicGain(v)
                  audio.setMicGain(v)
                }}
                className="mt-2 w-full accent-neon"
              />
            </label>
          </div>
          {showFx && (
            <>
              <FxSelector value={s.fx} onChange={s.setFx} />
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <button type="button" onClick={() => setPreviewFx((v) => !v)} className="btn-secondary !py-1.5 !text-sm">
                  {previewFx ? '⏹ ' + t('mic.stopFx') : '🎧 ' + t('mic.testFx')}
                </button>
                <label className="flex items-center gap-2 text-gray-300 cursor-pointer">
                  <input type="checkbox" checked={s.monitor} onChange={(e) => s.setMonitor(e.target.checked)} className="accent-neon" />
                  {t('mic.monitor')}
                  <span className="text-[11px] text-gray-500">({t('mic.monitorHint')})</span>
                </label>
              </div>
            </>
          )}
        </>
      )}
    </div>
  )
}
