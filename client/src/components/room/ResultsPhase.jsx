import TimerBar from '../TimerBar.jsx'
import { REACTIONS } from '../Reactions.jsx'
import { useI18n } from '../../lib/i18n.jsx'

export default function ResultsPhase({ room, me }) {
  const { t } = useI18n()
  const results = [...room.results].sort((a, b) => b.points - a.points)
  const standings = [...room.players].sort((a, b) => b.score - a.score)
  const last = room.round >= room.totalRounds
  return (
    <div className="grid lg:grid-cols-2 gap-6">
      <div className="rounded-2xl border border-pitch-600 bg-pitch-700 p-5 space-y-3">
        <h2 className="font-display font-black italic text-3xl text-neon">{t('res.title', { r: room.round })}</h2>
        {results.length === 0 && <p className="text-gray-400">{t('res.none')}</p>}
        {results.map((r, i) => (
          <div
            key={r.ownerId}
            className={`rounded-xl px-4 py-3 flex items-center gap-4 animate-rise ${i === 0 ? 'bg-gold/15 border border-gold/60' : 'bg-pitch-800'}`}
            style={{ animationDelay: `${i * 0.12}s` }}
          >
            <span className="font-display font-black text-3xl w-8 text-center">{i === 0 ? '🏆' : i + 1}</span>
            <div className="flex-1 min-w-0">
              <p className="font-display font-extrabold text-xl truncate" style={{ color: r.color }}>
                {r.name}
                {r.ownerId === me && <span className="text-xs text-neon ml-2">{t('room.you')}</span>}
              </p>
              <p className="text-sm text-gray-300">
                <span className="text-gold">{'★'.repeat(Math.round(r.avgStars))}</span>
                <span className="text-gray-600">{'★'.repeat(5 - Math.round(r.avgStars))}</span>
                <span className="ml-2 text-gray-400">
                  {t('res.stars')} {r.avgStars.toFixed(1)} ({r.votes})
                </span>
              </p>
              <p className="text-sm">
                {REACTIONS.filter((x) => r.reactions[x.id]).map((x) => (
                  <span key={x.id} className="mr-2">
                    {x.emoji}×{r.reactions[x.id]}
                  </span>
                ))}
              </p>
            </div>
            <span className="font-display font-black text-2xl text-gold">+{r.points}</span>
          </div>
        ))}
      </div>
      <div className="rounded-2xl border border-pitch-600 bg-pitch-700 p-5 space-y-3">
        <h2 className="font-display font-black italic text-3xl text-gold">{t('res.total')}</h2>
        <ol className="space-y-1.5">
          {standings.map((p, i) => (
            <li key={p.id} className="flex items-center justify-between bg-pitch-800 rounded-lg px-3 py-2">
              <span className="font-display font-bold text-lg">
                <span className="text-gray-500 mr-2">{i + 1}.</span>
                <span style={{ color: p.color }}>{p.name}</span>
              </span>
              <span className="font-display font-extrabold text-gold">
                {p.score} {t('room.pts')}
              </span>
            </li>
          ))}
        </ol>
        <TimerBar deadline={room.deadline} total={9000} label={last ? t('res.final') : t('res.next')} />
      </div>
    </div>
  )
}
