import { useState } from 'react'

export default function StarVote({ onVote, value }) {
  const [hover, setHover] = useState(0)
  const shown = hover || value || 0
  return (
    <div className="flex justify-center gap-1 sm:gap-2" onMouseLeave={() => setHover(0)}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          disabled={!!value}
          onMouseEnter={() => setHover(n)}
          onFocus={() => setHover(n)}
          onClick={() => onVote(n)}
          aria-label={`${n} / 5`}
          className={`text-5xl sm:text-6xl transition-transform ${!value ? 'hover:scale-125 active:scale-95' : ''} ${
            n <= shown ? 'text-gold drop-shadow-[0_0_12px_rgba(255,215,0,0.8)]' : 'text-gray-700'
          }`}
        >
          ★
        </button>
      ))}
    </div>
  )
}
