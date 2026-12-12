import { useMemo } from 'react'
import ClipPicker from '../ClipPicker.jsx'
import { useI18n } from '../../lib/i18n.jsx'
import { emitAck } from '../../lib/socket.js'

export default function PickPhase({ room, me }) {
  const { t } = useI18n()
  const isHost = room.hostId === me
  const host = room.players.find((p) => p.id === room.hostId)
  const tip = useMemo(() => ['pick.tip1', 'pick.tip2', 'pick.tip3'][room.round % 3], [room.round])

  const uploadVideo = async (file) => {
    const res = await fetch(`/api/rooms/${encodeURIComponent(room.code)}/video?clientId=${encodeURIComponent(me)}`, {
      method: 'POST',
      headers: { 'Content-Type': file.type || 'video/mp4' },
      body: file
    })
    if (!res.ok) {
      let msg = `HTTP ${res.status}`
      try {
        msg = (await res.json()).error ?? msg
      } catch {
        /* réponse non JSON */
      }
      throw new Error(msg)
    }
    return (await res.json()).url
  }

  const pick = async (clip) => {
    const { local, ...payload } = clip
    const res = await emitAck('pick_clip', payload)
    if (res.error) throw new Error(res.error)
  }

  if (isHost) return <ClipPicker onPick={(c) => pick(c).catch((e) => alert(e.message))} uploadVideo={uploadVideo} />

  return (
    <div className="rounded-2xl border border-pitch-600 bg-pitch-700 p-10 text-center space-y-4">
      <div className="text-6xl animate-bounce">🎬</div>
      <p className="font-display font-extrabold text-3xl tracking-wide">{t('pick.waiting', { name: host?.name ?? '…' })}</p>
      <p className="text-gray-400">{t(tip)}</p>
    </div>
  )
}
