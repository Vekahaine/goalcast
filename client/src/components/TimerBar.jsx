import { useEffect, useState } from 'react'
import { toLocal } from '../lib/socket.js'

/** Barre de temps restant vers une échéance serveur. */
export default function TimerBar({ deadline, total, color = 'bg-neon', label }) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 100)
    return () => clearInterval(id)
  }, [])
  if (!deadline) return null
  const end = toLocal(deadline)
  const remaining = Math.max(0, end - now)
  const pct = total ? Math.max(0, Math.min(100, (remaining / total) * 100)) : 0
  return (
    <div className="space-y-1">
      {label && (
        <div className="flex justify-between text-xs text-gray-400 font-display tracking-wider">
          <span>{label}</span>
          <span>{Math.ceil(remaining / 1000)}s</span>
        </div>
      )}
      <div className="h-2 bg-pitch-600 rounded-full overflow-hidden">
        <div className={`h-full ${color} transition-[width] duration-100 ease-linear`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  )
}
