/**
 * Ambiance de stade 100 % synthétisée (aucun fichier audio, aucun droit d'auteur) :
 * rumeur de foule pilotée par la "tension" de l'action, explosion de joie, "Ohhh" de déception,
 * sifflet de l'arbitre, poteau, filet, cornes de brume, sifflets du public, applaudissements.
 */

const caches = new WeakMap()

function makePink(ctx, secs) {
  const len = Math.floor(ctx.sampleRate * secs)
  const buf = ctx.createBuffer(2, len, ctx.sampleRate)
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch)
    let b0 = 0
    let b1 = 0
    let b2 = 0
    let b3 = 0
    let b4 = 0
    let b5 = 0
    let b6 = 0
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1
      b0 = 0.99886 * b0 + w * 0.0555179
      b1 = 0.99332 * b1 + w * 0.0750759
      b2 = 0.969 * b2 + w * 0.153852
      b3 = 0.8665 * b3 + w * 0.3104856
      b4 = 0.55 * b4 + w * 0.5329522
      b5 = -0.7616 * b5 - w * 0.016898
      d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11
      b6 = w * 0.115926
    }
  }
  return buf
}

function makeWhite(ctx, secs) {
  const len = Math.floor(ctx.sampleRate * secs)
  const buf = ctx.createBuffer(1, len, ctx.sampleRate)
  const d = buf.getChannelData(0)
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1
  return buf
}

/** Applaudissements : somme de centaines de "clap" (bruit très court, décroissance rapide). */
function makeApplause(ctx, secs) {
  const sr = ctx.sampleRate
  const len = Math.floor(sr * secs)
  const buf = ctx.createBuffer(2, len, sr)
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch)
    const claps = Math.floor(secs * 55)
    for (let c = 0; c < claps; c++) {
      const start = Math.floor(Math.random() * (len - sr * 0.05))
      const dur = Math.floor(sr * (0.008 + Math.random() * 0.02))
      const amp = 0.15 + Math.random() * 0.5
      let prev = 0
      for (let i = 0; i < dur; i++) {
        const w = Math.random() * 2 - 1
        const hp = w - prev * 0.6
        prev = w
        d[start + i] += hp * amp * Math.exp((-i / dur) * 5)
      }
    }
    // fondu aux bords pour une boucle propre
    const f = Math.floor(sr * 0.05)
    for (let i = 0; i < f; i++) {
      d[i] *= i / f
      d[len - 1 - i] *= i / f
    }
  }
  return buf
}

function buffersFor(ctx) {
  if (!caches.has(ctx)) {
    caches.set(ctx, { pink: makePink(ctx, 6), white: makeWhite(ctx, 2), applause: makeApplause(ctx, 5) })
  }
  return caches.get(ctx)
}

/** Précalcule les buffers (appelé pendant le test micro pour éviter un à-coup au lancement). */
export function warmupStadium(ctx) {
  buffersFor(ctx)
}

export class StadiumSound {
  constructor(ctx, out) {
    this.ctx = ctx
    this.bus = ctx.createGain()
    this.bus.connect(out)
    this.buf = buffersFor(ctx)
    this.sources = []
    this.bed = null
    this.stopped = false
  }

  // ───── utilitaires ─────
  src(buffer, loop = false) {
    const s = this.ctx.createBufferSource()
    s.buffer = buffer
    s.loop = loop
    this.sources.push(s)
    return s
  }

  osc(type, freq) {
    const o = this.ctx.createOscillator()
    o.type = type
    o.frequency.value = freq
    this.sources.push(o)
    return o
  }

  filter(type, freq, Q = 0.7, gain = 0) {
    const f = this.ctx.createBiquadFilter()
    f.type = type
    f.frequency.value = freq
    f.Q.value = Q
    f.gain.value = gain
    return f
  }

  gain(v = 0) {
    const g = this.ctx.createGain()
    g.gain.value = v
    return g
  }

  /** Enveloppe : liste de [délai, valeur] en rampes linéaires depuis 0. */
  env(param, t, pts) {
    param.setValueAtTime(0.0001, t)
    for (const [dt, v] of pts) param.linearRampToValueAtTime(Math.max(0.0001, v), t + dt)
  }

  start(node, t, offset = 0, stopAt = null) {
    if (node instanceof AudioBufferSourceNode) node.start(t, offset)
    else node.start(t)
    if (stopAt != null) node.stop(stopAt)
  }

  // ───── rumeur de fond ─────
  startBed() {
    if (this.bed) return
    const ctx = this.ctx
    const now = ctx.currentTime
    const n1 = this.src(this.buf.pink, true)
    const n2 = this.src(this.buf.pink, true)
    const bp = this.filter('bandpass', 420, 0.7)
    const bp2 = this.filter('bandpass', 1300, 1.1)
    const g1 = this.gain(1)
    const g2 = this.gain(0.35)
    const bed = this.gain(0)
    n1.connect(bp)
    bp.connect(g1)
    g1.connect(bed)
    n2.connect(bp2)
    bp2.connect(g2)
    g2.connect(bed)
    bed.connect(this.bus)
    const lfo = this.osc('sine', 0.23)
    const lfoG = this.gain(0.25)
    lfo.connect(lfoG)
    lfoG.connect(g1.gain)
    bed.gain.setValueAtTime(0.0001, now)
    bed.gain.linearRampToValueAtTime(0.14, now + 1.2)
    this.start(n1, now, Math.random() * 5)
    this.start(n2, now, Math.random() * 5)
    lfo.start(now)
    this.bed = { gain: bed, bp }
  }

  /** Applique la courbe de tension (0..1) sur la rumeur, à partir de t0 sur dur secondes. */
  automateBed(t0, dur, levelFn) {
    this.startBed()
    const N = Math.max(2, Math.ceil(dur * 20))
    const curve = new Float32Array(N)
    const fcurve = new Float32Array(N)
    for (let i = 0; i < N; i++) {
      const T = (i / (N - 1)) * dur
      const v = Math.max(0, Math.min(1, levelFn(T)))
      curve[i] = 0.08 + 0.55 * v
      fcurve[i] = 350 + 520 * v
    }
    const { gain, bp } = this.bed
    const now = this.ctx.currentTime
    const start = Math.max(t0, now + 0.03)
    gain.gain.cancelScheduledValues(now)
    gain.gain.setValueAtTime(gain.gain.value, now)
    gain.gain.linearRampToValueAtTime(curve[0], start - 0.01)
    gain.gain.setValueCurveAtTime(curve, start, dur)
    bp.frequency.cancelScheduledValues(now)
    bp.frequency.setValueAtTime(bp.frequency.value, now)
    bp.frequency.linearRampToValueAtTime(fcurve[0], start - 0.01)
    bp.frequency.setValueCurveAtTime(fcurve, start, dur)
  }

  // ───── événements ─────
  kick(t, power = 1) {
    const o = this.osc('sine', 140)
    o.frequency.setValueAtTime(150, t)
    o.frequency.exponentialRampToValueAtTime(45, t + 0.12)
    const g = this.gain()
    this.env(g.gain, t, [[0.005, 0.9 * power], [0.15, 0.0001]])
    o.connect(g)
    g.connect(this.bus)
    this.start(o, t, 0, t + 0.2)
    const n = this.src(this.buf.white)
    const hp = this.filter('highpass', 1500)
    const ng = this.gain()
    this.env(ng.gain, t, [[0.002, 0.4 * power], [0.03, 0.0001]])
    n.connect(hp)
    hp.connect(ng)
    ng.connect(this.bus)
    this.start(n, t, Math.random(), t + 0.06)
  }

  thud(t, power = 1) {
    const o = this.osc('sine', 90)
    o.frequency.setValueAtTime(95, t)
    o.frequency.exponentialRampToValueAtTime(35, t + 0.18)
    const g = this.gain()
    this.env(g.gain, t, [[0.008, 0.9 * power], [0.22, 0.0001]])
    o.connect(g)
    g.connect(this.bus)
    this.start(o, t, 0, t + 0.3)
    const n = this.src(this.buf.white)
    const lp = this.filter('lowpass', 420)
    const ng = this.gain()
    this.env(ng.gain, t, [[0.005, 0.6 * power], [0.2, 0.0001]])
    n.connect(lp)
    lp.connect(ng)
    ng.connect(this.bus)
    this.start(n, t, Math.random(), t + 0.3)
  }

  glove(t) {
    this.thud(t, 0.6)
    const n = this.src(this.buf.white)
    const bp = this.filter('bandpass', 1200, 1.2)
    const g = this.gain()
    this.env(g.gain, t, [[0.003, 0.6], [0.08, 0.0001]])
    n.connect(bp)
    bp.connect(g)
    g.connect(this.bus)
    this.start(n, t, Math.random(), t + 0.12)
  }

  net(t) {
    const n = this.src(this.buf.white)
    const bp = this.filter('bandpass', 2200, 0.6)
    const g = this.gain()
    this.env(g.gain, t, [[0.02, 0.45], [0.45, 0.0001]])
    n.connect(bp)
    bp.connect(g)
    g.connect(this.bus)
    this.start(n, t, Math.random(), t + 0.5)
  }

  clang(t) {
    this.kick(t, 0.6)
    const partials = [
      [420, 1],
      [1093, 0.6],
      [1730, 0.45],
      [2380, 0.3],
      [3150, 0.2]
    ]
    for (const [f, a] of partials) {
      const o = this.osc('sine', f)
      const g = this.gain()
      g.gain.setValueAtTime(0.0001, t)
      g.gain.linearRampToValueAtTime(0.3 * a, t + 0.004)
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.5)
      o.connect(g)
      g.connect(this.bus)
      this.start(o, t, 0, t + 1.6)
    }
  }

  /** Foule qui hurle de joie. */
  cheer(t, power = 1) {
    const n = this.src(this.buf.pink, true)
    const bp = this.filter('bandpass', 700, 0.6)
    bp.frequency.setValueAtTime(600, t)
    bp.frequency.linearRampToValueAtTime(1500, t + 0.5)
    bp.frequency.linearRampToValueAtTime(950, t + 5)
    const hs = this.filter('highshelf', 3000, 0.7, 4)
    const g = this.gain()
    this.env(g.gain, t, [[0.25, 1.1 * power], [1.2, 1.0 * power], [3.5, 0.6 * power], [7, 0.0001]])
    n.connect(bp)
    bp.connect(hs)
    hs.connect(g)
    g.connect(this.bus)
    this.start(n, t, Math.random() * 4, t + 7.2)
    // voix "aaaah" : oscillateurs désaccordés filtrés en formants
    const f1 = this.filter('bandpass', 800, 4)
    const f2 = this.filter('bandpass', 1250, 5)
    const vg = this.gain()
    this.env(vg.gain, t, [[0.3, 0.16 * power], [2.5, 0.12 * power], [5.5, 0.0001]])
    f1.connect(vg)
    f2.connect(vg)
    vg.connect(this.bus)
    for (let i = 0; i < 10; i++) {
      const o = this.osc('sawtooth', 220 + Math.random() * 300)
      o.frequency.setValueAtTime(o.frequency.value * 0.9, t)
      o.frequency.linearRampToValueAtTime(o.frequency.value * 1.05, t + 0.6)
      o.connect(f1)
      o.connect(f2)
      this.start(o, t + Math.random() * 0.2, 0, t + 5.8)
    }
    for (let i = 0; i < 6; i++) this.fanWhistle(t + 0.3 + Math.random() * 3)
    this.horn(t + 0.4)
    this.horn(t + 1.7)
    this.applause(t + 2.5, 0.6 * power, 5)
  }

  /** "Ohhhh" de déception / de frayeur. */
  ohh(t, power = 1, dur = 2.6) {
    const f1 = this.filter('bandpass', 450, 5)
    const f2 = this.filter('bandpass', 850, 7)
    const f2g = this.gain(0.5)
    const g = this.gain()
    this.env(g.gain, t, [[0.35, 0.9 * power], [dur * 0.55, 0.75 * power], [dur, 0.0001]])
    f1.connect(g)
    f2.connect(f2g)
    f2g.connect(g)
    g.connect(this.bus)
    for (let i = 0; i < 12; i++) {
      const base = 180 * (0.82 + Math.random() * 0.36)
      const o = this.osc('sawtooth', base)
      o.frequency.setValueAtTime(base * 1.12, t)
      o.frequency.exponentialRampToValueAtTime(base * 0.82, t + dur)
      o.connect(f1)
      o.connect(f2)
      this.start(o, t + Math.random() * 0.12, 0, t + dur + 0.1)
    }
    const n = this.src(this.buf.pink, true)
    const bp = this.filter('bandpass', 500, 1.5)
    const ng = this.gain()
    this.env(ng.gain, t, [[0.3, 0.35 * power], [dur, 0.0001]])
    n.connect(bp)
    bp.connect(ng)
    ng.connect(this.bus)
    this.start(n, t, Math.random() * 4, t + dur + 0.1)
  }

  boo(t, dur = 2.8) {
    const f1 = this.filter('bandpass', 300, 6)
    const f2 = this.filter('bandpass', 650, 6)
    const g = this.gain()
    this.env(g.gain, t, [[0.4, 0.8], [dur - 0.6, 0.7], [dur, 0.0001]])
    f1.connect(g)
    f2.connect(g)
    g.connect(this.bus)
    const vib = this.osc('sine', 5.5)
    const vibG = this.gain(4)
    vib.connect(vibG)
    for (let i = 0; i < 12; i++) {
      const o = this.osc('sawtooth', 120 + Math.random() * 45)
      vibG.connect(o.frequency)
      o.connect(f1)
      o.connect(f2)
      this.start(o, t + Math.random() * 0.2, 0, t + dur + 0.1)
    }
    this.start(vib, t, 0, t + dur + 0.1)
    this.fanWhistles(t + 0.1, dur, 10)
  }

  fanWhistle(t) {
    const f = 2200 + Math.random() * 1400
    const d = 0.3 + Math.random() * 0.6
    const o = this.osc('sine', f)
    o.frequency.setValueAtTime(f, t)
    o.frequency.linearRampToValueAtTime(f * (0.9 + Math.random() * 0.25), t + d)
    const g = this.gain()
    this.env(g.gain, t, [[0.03, 0.045], [d - 0.05, 0.04], [d, 0.0001]])
    o.connect(g)
    g.connect(this.bus)
    this.start(o, t, 0, t + d + 0.05)
  }

  fanWhistles(t, dur, count) {
    for (let i = 0; i < count; i++) this.fanWhistle(t + Math.random() * dur)
  }

  horn(t) {
    const g = this.gain()
    this.env(g.gain, t, [[0.05, 0.1], [0.9, 0.1], [1.05, 0.0001]])
    const lp = this.filter('lowpass', 1800)
    lp.connect(g)
    g.connect(this.bus)
    for (const f of [233.08, 293.66, 349.23]) {
      const o = this.osc('sawtooth', f * (0.99 + Math.random() * 0.02))
      o.connect(lp)
      this.start(o, t, 0, t + 1.1)
    }
  }

  whistle(t, pattern = 'short') {
    const P = {
      short: [[0, 0.22]],
      long: [[0, 0.95]],
      double: [[0, 0.18], [0.3, 0.5]],
      triple: [[0, 0.2], [0.35, 0.2], [0.7, 1.1]]
    }
    for (const [off, d] of P[pattern] ?? P.short) {
      const tt = t + off
      const g = this.gain()
      this.env(g.gain, tt, [[0.02, 0.22], [d - 0.03, 0.2], [d, 0.0001]])
      const trem = this.osc('sine', 28)
      const tremG = this.gain(0.08)
      trem.connect(tremG)
      tremG.connect(g.gain)
      for (const f of [2900, 3150]) {
        const o = this.osc('sine', f)
        o.connect(g)
        this.start(o, tt, 0, tt + d + 0.05)
      }
      const n = this.src(this.buf.white)
      const bp = this.filter('bandpass', 3000, 3)
      const ng = this.gain(0.15)
      n.connect(bp)
      bp.connect(ng)
      ng.connect(g)
      g.connect(this.bus)
      this.start(n, tt, Math.random(), tt + d + 0.05)
      this.start(trem, tt, 0, tt + d + 0.05)
    }
  }

  applause(t, level, dur) {
    const n = this.src(this.buf.applause, true)
    const hp = this.filter('highpass', 400)
    const g = this.gain()
    this.env(g.gain, t, [[0.4, level], [Math.max(0.5, dur - 1), level * 0.8], [dur, 0.0001]])
    n.connect(hp)
    hp.connect(g)
    g.connect(this.bus)
    this.start(n, t, Math.random() * 4, t + dur + 0.1)
  }

  swoosh(t) {
    const n = this.src(this.buf.pink, true)
    const bp = this.filter('bandpass', 300, 2)
    bp.frequency.setValueAtTime(300, t)
    bp.frequency.exponentialRampToValueAtTime(4500, t + 0.45)
    const g = this.gain()
    this.env(g.gain, t, [[0.25, 0.5], [0.55, 0.0001]])
    n.connect(bp)
    bp.connect(g)
    g.connect(this.bus)
    this.start(n, t, Math.random() * 4, t + 0.6)
    const o = this.osc('sine', 80)
    o.frequency.setValueAtTime(90, t + 0.3)
    o.frequency.exponentialRampToValueAtTime(38, t + 0.7)
    const og = this.gain()
    this.env(og.gain, t + 0.3, [[0.02, 0.5], [0.4, 0.0001]])
    o.connect(og)
    og.connect(this.bus)
    this.start(o, t + 0.3, 0, t + 0.8)
  }

  // ───── scénarios ─────
  playScenario(sc, t0) {
    const level = (T) => (T < sc.mainEnd ? sc.tension(T) : sc.tension(sc.mainEnd) * 0.85)
    this.automateBed(t0, sc.duration, level)
    for (const e of sc.events) {
      const t = t0 + e.t
      switch (e.type) {
        case 'pass':
          this.kick(t, 0.55)
          break
        case 'cross':
          this.kick(t, 0.8)
          break
        case 'shot':
          this.kick(t, e.power ?? 1)
          break
        case 'header':
          this.thud(t, 0.6)
          this.kick(t, 0.4)
          break
        case 'goal':
          this.net(t)
          this.cheer(t, 1)
          break
        case 'cheer':
          this.cheer(t, e.power ?? 0.7)
          break
        case 'post':
          this.clang(t)
          this.ohh(t + 0.15, 1.1)
          break
        case 'save':
          this.glove(t)
          this.ohh(t + 0.1, 0.9)
          this.applause(t + 1.4, 0.45, 4)
          break
        case 'miss':
          if (e.sound !== false) this.ohh(t, 1)
          break
        case 'tackle':
          this.thud(t, 1)
          this.ohh(t + 0.05, 0.8, 1.8)
          break
        case 'whistle':
          this.whistle(t, e.pattern ?? 'short')
          break
        case 'card':
          this.boo(t, 2.8)
          this.applause(t + 0.4, 0.3, 3)
          break
        case 'crowdwhistle':
          this.fanWhistles(t, e.dur ?? 2, 16)
          break
        case 'bonk':
          this.thud(t, 0.8)
          this.ohh(t + 0.1, 0.7, 1.6)
          break
        default:
          break
      }
    }
    this.swoosh(t0 + sc.mainEnd)
  }

  /** Ambiance générique pour une vidéo importée (vagues de foule, applaudissements). */
  playAmbient(t0, dur) {
    this.automateBed(t0, dur, (T) => 0.42 + 0.14 * Math.sin(T * 0.7) + 0.08 * Math.sin(T * 1.9 + 1))
    this.applause(t0 + 0.5, 0.25, Math.min(4, dur))
    this.fanWhistles(t0 + 1, dur - 1, Math.floor(dur * 0.8))
  }

  fadeOut(sec = 1) {
    if (this.stopped) return
    const now = this.ctx.currentTime
    this.bus.gain.cancelScheduledValues(now)
    this.bus.gain.setValueAtTime(this.bus.gain.value, now)
    this.bus.gain.linearRampToValueAtTime(0.0001, now + sec)
    setTimeout(() => this.stop(), sec * 1000 + 150)
  }

  stop() {
    if (this.stopped) return
    this.stopped = true
    for (const s of this.sources) {
      try {
        s.stop()
      } catch {
        /* pas démarrée ou déjà arrêtée */
      }
      try {
        s.disconnect()
      } catch {
        /* rien */
      }
    }
    this.sources = []
    try {
      this.bus.disconnect()
    } catch {
      /* rien */
    }
  }
}
