import { useCallback, useEffect, useRef, useState } from 'react'
import { audio } from '../audio/audioEngine.js'
import LobbyPhase from '../components/room/LobbyPhase.jsx'
import PickPhase from '../components/room/PickPhase.jsx'
import PlaybackPhase from '../components/room/PlaybackPhase.jsx'
import RecordPhase from '../components/room/RecordPhase.jsx'
import ResultsPhase from '../components/room/ResultsPhase.jsx'
import Podium from '../components/Podium.jsx'
import { useI18n } from '../lib/i18n.jsx'
import { useSettings } from '../lib/settings.jsx'
import { useRoom } from '../lib/useRoom.js'

export default function Multi({ initialCode }) {
  const r = useRoom()
  if (!r.connected && !r.room) return <Connecting />
  if (!r.room) return <MultiEntry roomApi={r} initialCode={initialCode} />
  return <RoomView roomApi={r} />
}

function Connecting() {
  const { t } = useI18n()
  return (
    <div className="max-w-xl mx-auto px-4 py-20 text-center">
      <div className="text-5xl animate-bounce">⚽</div>
      <p className="font-display text-xl tracking-widest mt-4 animate-pulse">{t('multi.connecting')}</p>
    </div>
  )
}

function MultiEntry({ roomApi, initialCode }) {
  const { t } = useI18n()
  const s = useSettings()
  const [code, setCode] = useState(initialCode ?? '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const errorText = (res) => {
    const key = `multi.err.${res.error}`
    const txt = t(key)
    return txt === key ? t('multi.err.generic', { msg: res.error }) : txt
  }

  const run = async (fn) => {
    if (!s.name.trim()) {
      setError(t('multi.needName'))
      return
    }
    setBusy(true)
    setError('')
    audio.ensure()
    const res = await fn()
    setBusy(false)
    if (res.error) setError(errorText(res))
    else window.history.replaceState(null, '', `?room=${res.code}`)
  }

  const formatCode = (v) => {
    const raw = v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6)
    return raw.length > 3 ? `${raw.slice(0, 3)}-${raw.slice(3)}` : raw
  }

  return (
    <div className="max-w-4xl mx-auto px-4 py-10 space-y-6">
      <h1 className="font-display font-black italic text-5xl text-gold">{t('multi.title')}</h1>
      {roomApi.notice && <p className="text-amber-300">{t(roomApi.notice)}</p>}
      <label className="block max-w-md">
        <span className="font-display font-bold tracking-widest text-sm text-gold">{t('home.name')}</span>
        <input
          value={s.name}
          maxLength={18}
          onChange={(e) => s.setName(e.target.value)}
          placeholder={t('home.namePh')}
          className="mt-1 w-full bg-pitch-800 border-2 border-pitch-600 focus:border-neon outline-none rounded-xl px-4 py-3 text-xl font-display font-bold"
        />
      </label>
      <div className="grid md:grid-cols-2 gap-4">
        <div className="rounded-2xl border-2 border-neon/40 bg-pitch-700 p-6 flex flex-col">
          <h2 className="font-display font-black italic text-3xl text-neon">{t('multi.create')}</h2>
          <p className="text-gray-300 text-sm mt-1 flex-1">{t('multi.createDesc')}</p>
          <button type="button" disabled={busy} className="btn-primary mt-4" onClick={() => run(() => roomApi.create(s.name.trim()))}>
            🏟️ {t('multi.create')}
          </button>
        </div>
        <form
          className="rounded-2xl border-2 border-gold/40 bg-pitch-700 p-6 flex flex-col"
          onSubmit={(e) => {
            e.preventDefault()
            run(() => roomApi.join(code, s.name.trim()))
          }}
        >
          <h2 className="font-display font-black italic text-3xl text-gold">{t('multi.join')}</h2>
          <p className="text-gray-300 text-sm mt-1">{t('multi.joinDesc')}</p>
          <input
            value={code}
            onChange={(e) => setCode(formatCode(e.target.value))}
            placeholder={t('multi.codePh')}
            className="mt-3 w-full bg-pitch-800 border-2 border-pitch-600 focus:border-gold outline-none rounded-xl px-4 py-3 text-3xl text-center font-display font-black tracking-[0.3em] uppercase"
          />
          <button type="submit" disabled={busy || code.length < 6} className="btn-gold mt-4">
            {t('multi.join')} →
          </button>
        </form>
      </div>
      {error && <p className="text-red-300 font-semibold">{error}</p>}
      {!roomApi.connected && <p className="text-amber-300 text-sm">{t('multi.offline')}</p>}
    </div>
  )
}

function RoomView({ roomApi }) {
  const { t } = useI18n()
  const { room, me, emit, leave, reactions, connected } = roomApi
  const isHost = room.hostId === me
  const cache = useRef(new Map())

  // Préchargement + décodage de toutes les prises de la manche dès le début des diffusions
  const getTake = useCallback((url) => {
    if (!url) return Promise.reject(new Error('no_take'))
    if (!cache.current.has(url)) {
      const ctx = audio.ensure()
      const p = fetch(url)
        .then((res) => {
          if (!res.ok) throw new Error(`http_${res.status}`)
          return res.arrayBuffer()
        })
        .then((buf) => ctx.decodeAudioData(buf))
      p.catch(() => cache.current.delete(url))
      cache.current.set(url, p)
    }
    return cache.current.get(url)
  }, [])

  useEffect(() => {
    for (const tk of room.takes ?? []) if (tk.audioUrl) getTake(tk.audioUrl).catch(() => {})
  }, [room.takes, getTake])

  useEffect(() => {
    if (room.phase === 'pick') cache.current.clear()
  }, [room.phase, room.round])

  const phase = room.phase
  const inGame = phase !== 'lobby'

  return (
    <div className="max-w-7xl mx-auto px-4 py-5 space-y-4">
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-pitch-600 bg-pitch-700/70 px-4 py-2.5">
        <span className="font-display font-black text-2xl tracking-[0.2em] text-gold">{room.code}</span>
        <span className="font-display font-bold tracking-widest text-sm bg-pitch-800 rounded px-2 py-0.5 text-neon">{t(`phase.${phase}`)}</span>
        {inGame && phase !== 'podium' && (
          <span className="font-display font-bold tracking-widest text-sm text-gray-300">{t('room.round', { r: room.round, n: room.totalRounds })}</span>
        )}
        <div className="flex-1 flex flex-wrap gap-1.5 justify-end">
          {inGame &&
            [...room.players]
              .sort((a, b) => b.score - a.score)
              .map((p) => (
                <span
                  key={p.id}
                  className={`text-xs font-bold rounded-full px-2 py-0.5 bg-pitch-800 border ${p.connected ? 'border-pitch-600' : 'border-pitch-600 opacity-40'}`}
                  style={{ color: p.color }}
                >
                  {p.name} · {p.score}
                </span>
              ))}
        </div>
        {isHost && ['prepare', 'recording', 'playback', 'vote', 'results'].includes(phase) && (
          <button type="button" className="btn-secondary !py-1 !px-3 !text-sm" onClick={() => emit('host_skip')}>
            {t('room.skip')}
          </button>
        )}
        <button type="button" className="btn-secondary !py-1 !px-3 !text-sm" onClick={leave}>
          {t('room.leave')}
        </button>
      </div>
      {!connected && <p className="text-amber-300 text-sm">{t('multi.offline')}</p>}

      {phase === 'lobby' && <LobbyPhase room={room} me={me} emit={emit} />}
      {phase === 'pick' && <PickPhase room={room} me={me} emit={emit} />}
      {(phase === 'prepare' || phase === 'recording') && <RecordPhase key={`rec-${room.round}`} room={room} me={me} emit={emit} />}
      {(phase === 'playback' || phase === 'vote') && room.playback && (
        <PlaybackPhase key={`pb-${room.round}-${room.playback.index}`} room={room} me={me} emit={emit} reactions={reactions} getTake={getTake} />
      )}
      {phase === 'results' && <ResultsPhase room={room} me={me} />}
      {phase === 'podium' && (
        <div className="space-y-4">
          <Podium players={room.players} me={me} />
          <div className="text-center">
            {isHost ? (
              <button type="button" className="btn-gold text-xl" onClick={() => emit('play_again')}>
                🔁 {t('pod.again')}
              </button>
            ) : (
              <p className="text-gray-400">{t('pod.waitHost')}</p>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
