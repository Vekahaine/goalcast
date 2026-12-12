import { useRef, useState } from 'react'
import Stage from '../Stage.jsx'
import { useI18n } from '../../lib/i18n.jsx'
import { emitAck, toLocal } from '../../lib/socket.js'
import { useSettings } from '../../lib/settings.jsx'

export default function RecordPhase({ room, me, emit }) {
  const { t } = useI18n()
  const s = useSettings()
  const [upload, setUpload] = useState(null) // null | 'uploading' | 'done' | {error}
  const blobRef = useRef(null)
  const meP = room.players.find((p) => p.id === me)
  const spectator = room.phase === 'recording' && meP && !meP.participant
  const startAt = room.phase === 'recording' && room.startAt && !spectator ? toLocal(room.startAt) : null
  const readyCount = room.players.filter((p) => p.connected && p.ready).length
  const connectedCount = room.players.filter((p) => p.connected).length

  const send = async (take) => {
    if (!take?.voiceBlob || take.voiceBlob.size < 64) {
      setUpload({ error: 'empty' })
      return
    }
    blobRef.current = take
    setUpload('uploading')
    const data = await take.voiceBlob.arrayBuffer()
    const res = await emitAck('upload_take', { round: room.round, mime: take.voiceMime || take.voiceBlob.type, data }, 30000)
    setUpload(res.ok ? 'done' : { error: res.error ?? 'unknown' })
  }

  return (
    <div className="grid lg:grid-cols-[1fr_300px] gap-6">
      <div>
        {spectator ? (
          <div className="rounded-xl border border-pitch-600 bg-pitch-700 p-8 text-center text-gray-300">{t('rec.spectator')}</div>
        ) : (
          <Stage
            clip={room.clip}
            mode="record"
            commentator={s.name.trim() || meP?.name}
            fx={s.fx}
            monitor={s.monitor}
            startAt={startAt}
            onReady={() => emit('clip_ready')}
            onDone={send}
            overlay={
              upload && (
                <div className="absolute inset-0 flex items-center justify-center bg-black/65 p-6">
                  <div className="text-center space-y-3">
                    {upload === 'uploading' && <p className="font-display text-2xl animate-pulse">{t('rec.uploading')}</p>}
                    {upload === 'done' && <p className="font-display text-2xl text-neon">{t('rec.waitingOthers')}</p>}
                    {upload?.error && (
                      <>
                        <p className="text-red-300">{upload.error === 'empty' ? t('rec.noTake') : t('rec.uploadError', { msg: upload.error })}</p>
                        {blobRef.current && upload.error !== 'late' && (
                          <button type="button" className="btn-secondary" onClick={() => send(blobRef.current)}>
                            {t('rec.retryUpload')}
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              )
            }
          />
        )}
      </div>
      <aside className="space-y-3">
        <div className="rounded-xl border border-pitch-600 bg-pitch-700 p-4">
          {room.phase === 'prepare' && (
            <p className="font-display tracking-widest text-gold mb-2">{t('rec.loadingPlayers', { n: readyCount, t: connectedCount })}</p>
          )}
          <ul className="space-y-1.5">
            {room.players
              .filter((p) => p.connected)
              .map((p) => {
                const st = room.phase === 'prepare' ? p.ready : p.uploaded
                return (
                  <li key={p.id} className="flex items-center justify-between text-sm">
                    <span style={{ color: p.color }} className="font-bold truncate">
                      {p.name}
                    </span>
                    <span className={st ? 'text-neon' : 'text-gray-500'}>{st ? '✓' : room.phase === 'recording' ? '🎙️…' : '…'}</span>
                  </li>
                )
              })}
          </ul>
        </div>
        <p className="text-xs text-gray-500">{t('home.headphones')}</p>
      </aside>
    </div>
  )
}
