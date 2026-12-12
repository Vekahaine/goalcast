import { useEffect, useRef, useState } from 'react'

/** Vumètre segmenté temps réel (RMS + crête maintenue + voyant de saturation). */
export default function VuMeter({ analyser, segments = 28, height = 16, label }) {
  const canvasRef = useRef(null)
  const [sat, setSat] = useState(false)

  useEffect(() => {
    let raf = 0
    let peak = 0
    let peakT = 0
    let satUntil = 0
    let satState = false
    let buf = new Float32Array(2048)
    const draw = () => {
      raf = requestAnimationFrame(draw)
      const c = canvasRef.current
      if (!c) return
      const g = c.getContext('2d')
      const w = c.width
      const h = c.height
      g.clearRect(0, 0, w, h)
      let level = 0
      let pk = 0
      if (analyser) {
        if (buf.length !== analyser.fftSize) buf = new Float32Array(analyser.fftSize)
        analyser.getFloatTimeDomainData(buf)
        let sum = 0
        for (let i = 0; i < buf.length; i++) {
          const v = buf[i]
          sum += v * v
          const a = v < 0 ? -v : v
          if (a > pk) pk = a
        }
        const rms = Math.sqrt(sum / buf.length)
        const db = 20 * Math.log10(rms + 1e-6)
        level = Math.max(0, Math.min(1, (db + 55) / 52))
      }
      const now = performance.now()
      if (level >= peak) {
        peak = level
        peakT = now
      } else if (now - peakT > 700) peak = Math.max(level, peak - 0.012)
      if (pk > 0.98) satUntil = now + 1200
      const s = now < satUntil
      if (s !== satState) {
        satState = s
        setSat(s)
      }
      const gap = 3
      const sw = (w - gap * (segments - 1)) / segments
      for (let i = 0; i < segments; i++) {
        const pos = i / segments
        const lit = pos < level
        let col = '#00E676'
        if (pos >= 0.85) col = '#FF1744'
        else if (pos >= 0.65) col = '#FFD700'
        g.fillStyle = lit ? col : '#1f2937'
        g.fillRect(i * (sw + gap), 0, sw, h)
      }
      const pi = Math.min(segments - 1, Math.floor(peak * segments))
      if (peak > 0.02) {
        g.fillStyle = '#ffffff'
        g.fillRect(pi * (sw + gap), 0, sw, h)
      }
    }
    draw()
    return () => cancelAnimationFrame(raf)
  }, [analyser, segments])

  return (
    <div className="flex items-center gap-2 w-full">
      {label && <span className="font-display font-bold text-xs tracking-widest text-gray-400 w-12 shrink-0">{label}</span>}
      <canvas ref={canvasRef} width={segments * 14} height={height * 2} className="flex-1 min-w-0 rounded-sm" style={{ height }} />
      <span
        className={`font-display font-bold text-xs px-1.5 py-0.5 rounded tracking-wider ${sat ? 'bg-live text-white animate-pulse' : 'bg-gray-800 text-gray-500'}`}
      >
        SAT
      </span>
    </div>
  )
}
