import { useMemo } from 'react'
import { useI18n } from '../lib/i18n.jsx'

const CONFETTI_COLORS = ['#00E676', '#FFD700', '#FFFFFF', '#FF1744', '#40C4FF']

export default function Podium({ players, me }) {
  const { t } = useI18n()
  const ranked = [...players].sort((a, b) => b.score - a.score)
  const top = [ranked[1], ranked[0], ranked[2]]
  const heights = ['h-28', 'h-40', 'h-20']
  const medals = ['🥈', '🥇', '🥉']
  const awards = [t('pod.award2'), t('pod.award1'), t('pod.award3')]
  const confetti = useMemo(
    () =>
      Array.from({ length: 70 }, (_, i) => ({
        id: i,
        left: Math.random() * 100,
        delay: Math.random() * 3,
        dur: 2.5 + Math.random() * 2.5,
        color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
        rot: Math.random() * 360
      })),
    []
  )
  return (
    <div className="relative overflow-hidden rounded-2xl border border-gold/40 bg-gradient-to-b from-pitch-700 to-pitch p-6">
      <div className="absolute inset-0 pointer-events-none">
        {confetti.map((c) => (
          <span
            key={c.id}
            className="absolute -top-4 w-2 h-3 animate-confetti"
            style={{ left: `${c.left}%`, background: c.color, animationDelay: `${c.delay}s`, animationDuration: `${c.dur}s`, transform: `rotate(${c.rot}deg)` }}
          />
        ))}
      </div>
      <h2 className="relative text-center font-display font-black italic text-4xl sm:text-5xl text-gold tracking-wider mb-8">{t('pod.title')}</h2>
      <div className="relative flex items-end justify-center gap-3 sm:gap-6">
        {top.map((p, i) =>
          p ? (
            <div key={p.id} className="flex flex-col items-center w-28 sm:w-40 animate-rise" style={{ animationDelay: `${[0.4, 0.9, 0][i]}s` }}>
              <span className="text-4xl sm:text-5xl mb-1">{medals[i]}</span>
              <span className="font-display font-extrabold text-lg sm:text-2xl truncate max-w-full" style={{ color: p.color }}>
                {p.name}
                {p.id === me ? ' ★' : ''}
              </span>
              <span className="text-gold font-display font-bold text-xl">
                {p.score} {t('room.pts')}
              </span>
              <span className="text-[11px] text-gray-400 text-center leading-tight mb-2">{awards[i]}</span>
              <div
                className={`w-full ${heights[i]} rounded-t-lg flex items-start justify-center pt-2 font-display font-black text-4xl ${
                  i === 1 ? 'bg-gold text-pitch' : 'bg-pitch-600 text-white'
                }`}
              >
                {[2, 1, 3][i]}
              </div>
            </div>
          ) : (
            <div key={`empty-${i}`} className="w-28 sm:w-40" />
          )
        )}
      </div>
      {ranked.length > 3 && (
        <ol className="relative mt-6 max-w-md mx-auto space-y-1" start={4}>
          {ranked.slice(3).map((p, i) => (
            <li key={p.id} className="flex justify-between bg-pitch-800/80 rounded px-3 py-1.5 text-sm">
              <span>
                {i + 4}. <span style={{ color: p.color }}>{p.name}</span>
              </span>
              <span className="text-gold">
                {p.score} {t('room.pts')}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}
