import { useEffect, useState } from 'react'
import MicCheck from '../MicCheck.jsx'
import { useI18n } from '../../lib/i18n.jsx'
import { useSettings } from '../../lib/settings.jsx'

export default function LobbyPhase({ room, me, emit }) {
  const { t } = useI18n()
  const { micOk } = useSettings()
  const [copied, setCopied] = useState(false)
  const isHost = room.hostId === me
  const connected = room.players.filter((p) => p.connected)
  const allMics = connected.every((p) => p.micOk)

  useEffect(() => {
    emit('set_mic', { ok: micOk })
  }, [micOk, emit])

  const copy = async () => {
    const url = `${location.origin}${location.pathname}?room=${room.code}`
    try {
      await navigator.clipboard.writeText(url)
    } catch {
      const ta = document.createElement('textarea')
      ta.value = url
      document.body.appendChild(ta)
      ta.select()
      document.execCommand('copy')
      ta.remove()
    }
    setCopied(true)
    setTimeout(() => setCopied(false), 1800)
  }

  return (
    <div className="grid lg:grid-cols-[1fr_400px] gap-6">
      <div className="space-y-5">
        <div className="rounded-2xl border-2 border-gold/50 bg-gradient-to-br from-pitch-700 to-pitch-800 p-6 text-center">
          <p className="font-display font-bold tracking-[0.3em] text-sm text-gray-400">{t('room.code')}</p>
          <p className="font-display font-black italic text-7xl sm:text-8xl text-gold tracking-[0.12em] drop-shadow-[0_0_25px_rgba(255,215,0,0.35)]">{room.code}</p>
          <button type="button" className="btn-secondary mt-3" onClick={copy}>
            {copied ? '✓ ' + t('room.copied') : '🔗 ' + t('room.copy')}
          </button>
        </div>

        <div>
          <h3 className="font-display font-extrabold tracking-widest mb-2">{t('room.players', { n: room.players.length })}</h3>
          <div className="grid sm:grid-cols-2 gap-2">
            {room.players.map((p) => (
              <div
                key={p.id}
                className={`flex items-center gap-3 rounded-xl border bg-pitch-700 px-3 py-2.5 ${p.connected ? 'border-pitch-600' : 'border-pitch-600 opacity-50'}`}
              >
                <span className="w-10 h-10 rounded-full flex items-center justify-center font-display font-black text-xl text-pitch" style={{ background: p.color }}>
                  {p.name.slice(0, 1).toUpperCase()}
                </span>
                <div className="flex-1 min-w-0">
                  <p className="font-display font-bold text-lg truncate">
                    {p.name}
                    {p.id === room.hostId && <span className="ml-2 text-xs text-gold">👑 {t('room.host')}</span>}
                    {p.id === me && <span className="ml-2 text-xs text-neon">{t('room.you')}</span>}
                  </p>
                  <p className={`text-xs ${!p.connected ? 'text-gray-500' : p.micOk ? 'text-neon' : 'text-amber-300'}`}>
                    {!p.connected ? t('room.offline') : p.micOk ? '🎤 ' + t('room.micOk') : '⏳ ' + t('room.micMissing')}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {isHost ? (
          <div className="rounded-2xl border border-pitch-600 bg-pitch-700 p-4 space-y-3">
            <div className="flex items-center gap-3">
              <span className="text-sm text-gray-300">{t('room.rounds')}</span>
              {[3, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => emit('set_settings', { rounds: n })}
                  className={`font-display font-black text-xl w-12 h-10 rounded-lg border-2 ${
                    room.settings.rounds === n ? 'border-neon bg-neon text-pitch' : 'border-pitch-600 text-gray-300'
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
            {connected.length < 2 && <p className="text-xs text-amber-300">{t('room.soloWarn')}</p>}
            {!allMics && <p className="text-xs text-amber-300">{t('room.waitMics')}</p>}
            <button type="button" className={allMics ? 'btn-primary w-full text-xl' : 'btn-secondary w-full'} onClick={() => emit('start_game')}>
              {allMics ? '▶ ' + t('room.start') : t('room.startAnyway')}
            </button>
          </div>
        ) : (
          <p className="text-center text-gray-400 animate-pulse">{t('room.waitHost')}</p>
        )}
      </div>
      <MicCheck />
    </div>
  )
}
