import { useEffect, useRef, useState } from 'react'
import { useI18n } from '../lib/i18n.jsx'

export const REACTIONS = [
  { id: 'frissons', emoji: '⚡', cls: 'from-sky-400 to-cyan-300' },
  { id: 'rouge', emoji: '🟥', cls: 'from-red-500 to-rose-400' },
  { id: 'legendaire', emoji: '👑', cls: 'from-yellow-300 to-amber-400' },
  { id: 'horsjeu', emoji: '🚩', cls: 'from-orange-400 to-amber-300' }
]
const EMOJI = Object.fromEntries(REACTIONS.map((r) => [r.id, r.emoji]))

export function ReactionBar({ onReact, disabled }) {
  const { t } = useI18n()
  const last = useRef(0)
  return (
    <div className="grid grid-cols-4 gap-2">
      {REACTIONS.map((r) => (
        <button
          key={r.id}
          type="button"
          disabled={disabled}
          onClick={() => {
            const now = Date.now()
            if (now - last.current < 350) return
            last.current = now
            onReact(r.id)
          }}
          className="group rounded-xl bg-pitch-700 border border-pitch-600 hover:border-white/40 active:scale-95 transition px-2 py-2 flex flex-col items-center disabled:opacity-40"
        >
          <span className="text-2xl sm:text-3xl transition group-hover:scale-125 group-active:scale-90">{r.emoji}</span>
          <span className={`font-display font-bold text-xs sm:text-sm bg-gradient-to-r ${r.cls} bg-clip-text text-transparent`}>{t(`react.${r.id}`)}</span>
        </button>
      ))}
    </div>
  )
}

/** Réactions qui s'envolent par-dessus la diffusion. */
export function FloatingReactions({ reactions }) {
  const [items, setItems] = useState([])
  const seen = useRef(new Set())
  const timers = useRef([])
  useEffect(() => () => timers.current.forEach(clearTimeout), [])
  useEffect(() => {
    const fresh = reactions.filter((r) => !seen.current.has(r.id))
    if (!fresh.length) return
    for (const r of fresh) seen.current.add(r.id)
    setItems((cur) => [...cur, ...fresh.map((r) => ({ ...r, x: 8 + Math.random() * 84, drift: (Math.random() - 0.5) * 60 }))])
    const ids = fresh.map((r) => r.id)
    timers.current.push(setTimeout(() => setItems((cur) => cur.filter((i) => !ids.includes(i.id))), 2600))
  }, [reactions])
  return (
    <div className="absolute inset-0 pointer-events-none overflow-hidden">
      {items.map((r) => (
        <div key={r.id} className="absolute bottom-6 animate-float-up flex flex-col items-center" style={{ left: `${r.x}%`, '--drift': `${r.drift}px` }}>
          <span className="text-4xl sm:text-5xl drop-shadow-lg">{EMOJI[r.type]}</span>
          <span className="text-[11px] font-bold px-1.5 rounded bg-black/60" style={{ color: r.color }}>
            {r.from}
          </span>
        </div>
      ))}
    </div>
  )
}
