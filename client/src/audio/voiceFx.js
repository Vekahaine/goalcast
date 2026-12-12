/** Filtres vocaux fun : chaîne Web Audio entre le micro et l'enregistrement. */

export const FX_IDS = ['clean', 'tvhd', 'radio', 'echo']
export const FX_ICONS = { clean: '🎙️', tvhd: '📺', radio: '📻', echo: '🏟️' }

function biquad(ctx, type, freq, Q = 0.7, gain = 0) {
  const f = ctx.createBiquadFilter()
  f.type = type
  f.frequency.value = freq
  f.Q.value = Q
  f.gain.value = gain
  return f
}

function gainNode(ctx, v) {
  const g = ctx.createGain()
  g.gain.value = v
  return g
}

function distortionCurve(k) {
  const n = 2048
  const c = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1
    c[i] = ((1 + k) * x) / (1 + k * Math.abs(x))
  }
  return c
}

const impulseCache = new WeakMap()
function stadiumImpulse(ctx) {
  if (impulseCache.has(ctx)) return impulseCache.get(ctx)
  const secs = 2.6
  const len = Math.floor(ctx.sampleRate * secs)
  const buf = ctx.createBuffer(2, len, ctx.sampleRate)
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch)
    for (let i = 0; i < len; i++) {
      const t = i / len
      // premières réflexions (gradins) puis queue diffuse
      const early = i < ctx.sampleRate * 0.08 && Math.random() < 0.004 ? 0.8 : 0
      d[i] = ((Math.random() * 2 - 1) * Math.pow(1 - t, 2.8) + early) * 0.6
    }
  }
  impulseCache.set(ctx, buf)
  return buf
}

function hissBuffer(ctx) {
  const len = ctx.sampleRate * 2
  const buf = ctx.createBuffer(1, len, ctx.sampleRate)
  const d = buf.getChannelData(0)
  for (let i = 0; i < len; i++) {
    // souffle + craquements aléatoires façon AM
    d[i] = (Math.random() * 2 - 1) * 0.5 + (Math.random() < 0.0008 ? (Math.random() * 2 - 1) * 4 : 0)
  }
  return buf
}

function compressor(ctx, threshold, ratio, attack = 0.005, release = 0.2, knee = 8) {
  const c = ctx.createDynamicsCompressor()
  c.threshold.value = threshold
  c.ratio.value = ratio
  c.attack.value = attack
  c.release.value = release
  c.knee.value = knee
  return c
}

export function createVoiceFx(ctx, id) {
  const input = ctx.createGain()
  const output = ctx.createGain()
  const nodes = [input, output]
  const sources = []
  const link = (...ns) => {
    for (let i = 0; i < ns.length - 1; i++) ns[i].connect(ns[i + 1])
    for (const n of ns) if (!nodes.includes(n)) nodes.push(n)
  }

  switch (id) {
    case 'radio': {
      // Micro radio AM années 80 : bande étroite, saturation, souffle
      const hp = biquad(ctx, 'highpass', 550, 0.8)
      const pk = biquad(ctx, 'peaking', 1600, 1.2, 7)
      const ws = ctx.createWaveShaper()
      ws.curve = distortionCurve(28)
      ws.oversample = '2x'
      const lp = biquad(ctx, 'lowpass', 2900, 0.9)
      const comp = compressor(ctx, -30, 8)
      const make = gainNode(ctx, 1.5)
      link(input, hp, pk, ws, lp, comp, make, output)
      const hiss = ctx.createBufferSource()
      hiss.buffer = hissBuffer(ctx)
      hiss.loop = true
      const hbp = biquad(ctx, 'bandpass', 3200, 0.8)
      const hg = gainNode(ctx, 0.018)
      link(hiss, hbp, hg, output)
      hiss.start()
      sources.push(hiss)
      break
    }
    case 'tvhd': {
      // Commentateur TV HD : présence, brillance, compression "broadcast"
      const hp = biquad(ctx, 'highpass', 90, 0.7)
      const ls = biquad(ctx, 'lowshelf', 180, 0.7, 3)
      const pres = biquad(ctx, 'peaking', 3000, 1, 3.5)
      const hs = biquad(ctx, 'highshelf', 7500, 0.7, 5)
      const comp = compressor(ctx, -26, 4, 0.004, 0.2)
      const make = gainNode(ctx, 1.6)
      link(input, hp, ls, pres, hs, comp, make, output)
      break
    }
    case 'echo': {
      // Écho de stade : réverbération de grande salle + écho de sono
      const hp = biquad(ctx, 'highpass', 110, 0.7)
      const comp = compressor(ctx, -22, 3)
      const dry = gainNode(ctx, 1)
      const conv = ctx.createConvolver()
      conv.buffer = stadiumImpulse(ctx)
      const wet = gainNode(ctx, 0.5)
      const delay = ctx.createDelay(1.5)
      delay.delayTime.value = 0.32
      const lp = biquad(ctx, 'lowpass', 3000, 0.7)
      const fb = gainNode(ctx, 0.38)
      const dGain = gainNode(ctx, 0.35)
      link(input, hp, comp)
      link(comp, dry, output)
      link(comp, conv, wet, output)
      link(comp, delay, lp, fb)
      fb.connect(delay)
      link(lp, dGain, output)
      break
    }
    default: {
      // Voix claire : coupe-bas + compression douce
      const hp = biquad(ctx, 'highpass', 85, 0.7)
      const comp = compressor(ctx, -18, 2.5)
      const make = gainNode(ctx, 1.2)
      link(input, hp, comp, make, output)
    }
  }

  return {
    input,
    output,
    dispose() {
      for (const s of sources) {
        try {
          s.stop()
        } catch {
          /* déjà arrêtée */
        }
      }
      for (const n of nodes) {
        try {
          n.disconnect()
        } catch {
          /* déjà déconnecté */
        }
      }
    }
  }
}
