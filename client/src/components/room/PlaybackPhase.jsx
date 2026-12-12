import { useMemo, useState } from 'react'
import Stage from '../Stage.jsx'
import StarVote from '../StarVote.jsx'
import TimerBar from '../TimerBar.jsx'
import { FloatingReactions, ReactionBar } from '../Reactions.jsx'
import { useI18n } from '../../lib/i18n.jsx'
import { toLocal } from '../../lib/socket.js'

export default function PlaybackPhase({ room, me, emit, reactions, getTake }) {
  const { t } = useI18n()
  const pb = room.playback
  const owner = room.players.find((p) => p.id === pb.ownerId)
  const mine = pb.ownerId === me
  const [myVote, setMyVote] = useState(0)
  const voice = useMemo(() => getTake(pb.audioUrl), [getTake, pb.audioUrl])
  const startAt = useMemo(() => toLocal(pb.startAt), [pb.startAt])
  const recent = reactions.filter((r) => Date.now() - r.at < 4000)

  const intro = (
    <div className="text-center animate-pop">
      <p className="font-display font-bold tracking-[0.35em] text-gold">{t('pb.intro', { i: pb.index + 1, n: pb.total })}</p>
      <p className="font-display font-bold tracking-widest text-gray-300 mt-2">{mine ? t('pb.yours') : t('pb.onMic')}</p>
      <p className="font-display font-black italic text-6xl sm:text-7xl mt-1" style={{ color: owner?.color ?? '#fff' }}>
        {owner?.name ?? '?'}
      </p>
    </div>
  )

  return (
    <div className="grid lg:grid-cols-[1fr_340px] gap-6">
      <Stage
        clip={room.clip}
        mode="playback"
        commentator={owner?.name ?? '?'}
        voice={voice}
        startAt={startAt}
        intro={intro}
        overlay={<FloatingReactions reactions={recent} />}
      />
      <aside className="space-y-4">
        <ReactionBar onReact={(type) => emit('react', { type })} />
        {room.phase === 'vote' && (
          <div className="rounded-2xl border-2 border-gold/50 bg-pitch-700 p-4 space-y-3 animate-pop">
            {mine ? (
              <p className="font-display font-bold text-xl text-center text-gold">{t('vote.owner')}</p>
            ) : (
              <>
                <p className="font-display font-extrabold text-lg text-center tracking-wide">{t('vote.title', { name: owner?.name ?? '?' })}</p>
                <StarVote
                  value={myVote}
                  onVote={(n) => {
                    setMyVote(n)
                    emit('vote', { stars: n })
                  }}
                />
                {myVote > 0 && <p className="text-center text-neon text-sm">{t('vote.done')}</p>}
              </>
            )}
            <p className="text-center text-xs text-gray-400">{t('vote.count', { v: pb.votes, e: pb.eligible })}</p>
            <TimerBar deadline={room.deadline} total={12000} color="bg-gold" />
          </div>
        )}
      </aside>
    </div>
  )
}
