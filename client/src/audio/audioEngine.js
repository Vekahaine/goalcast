import { createVoiceFx } from './voiceFx.js'

/** Singleton : AudioContext, bus master (limiteur) et micro partagé par toute l'app. */
class AudioEngine {
  constructor() {
    this.ctx = null
    this.master = null
    this.sink = null
    this.mic = null
    this.micGain = 1
    this.monitor = null
    this.listeners = new Set()
  }

  ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext
      this.ctx = new AC({ latencyHint: 'interactive' })
      const lim = this.ctx.createDynamicsCompressor()
      lim.threshold.value = -3
      lim.knee.value = 0
      lim.ratio.value = 20
      lim.attack.value = 0.002
      lim.release.value = 0.15
      this.master = this.ctx.createGain()
      this.master.gain.value = 0.9
      this.master.connect(lim)
      lim.connect(this.ctx.destination)
      // "puits" silencieux : garantit que les analyseurs sont bien traités par le graphe
      this.sink = this.ctx.createGain()
      this.sink.gain.value = 0
      this.sink.connect(this.ctx.destination)
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {})
    return this.ctx
  }

  on(fn) {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  emit(evt) {
    for (const fn of this.listeners) fn(evt)
  }

  get micSupported() {
    return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia)
  }

  async openMic(deviceId) {
    this.ensure()
    this.closeMic()
    const base = { echoCancellation: true, noiseSuppression: false, autoGainControl: false, channelCount: 1 }
    let stream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: deviceId ? { ...base, deviceId: { exact: deviceId } } : base })
    } catch (e) {
      if (deviceId && (e.name === 'OverconstrainedError' || e.name === 'NotFoundError')) {
        stream = await navigator.mediaDevices.getUserMedia({ audio: base })
      } else throw e
    }
    const source = this.ctx.createMediaStreamSource(stream)
    const output = this.ctx.createGain()
    output.gain.value = this.micGain
    const analyser = this.ctx.createAnalyser()
    analyser.fftSize = 1024
    analyser.smoothingTimeConstant = 0.2
    source.connect(output)
    output.connect(analyser)
    analyser.connect(this.sink)
    const track = stream.getAudioTracks()[0]
    this.mic = { stream, source, output, analyser, deviceId: track?.getSettings?.().deviceId ?? deviceId ?? '', label: track?.label ?? '' }
    track?.addEventListener('ended', () => {
      if (this.mic?.stream === stream) {
        this.closeMic()
        this.emit('micended')
      }
    })
    this.emit('micopen')
    return this.mic
  }

  closeMic() {
    if (!this.mic) return
    this.setMonitor(false)
    for (const t of this.mic.stream.getTracks()) t.stop()
    try {
      this.mic.source.disconnect()
      this.mic.output.disconnect()
      this.mic.analyser.disconnect()
    } catch {
      /* rien */
    }
    this.mic = null
  }

  setMicGain(v) {
    this.micGain = v
    if (this.mic) this.mic.output.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02)
  }

  /** Retour casque du micro (avec effet) pour tester les filtres. */
  setMonitor(on, fxId = 'clean') {
    if (this.monitor) {
      try {
        this.mic?.output.disconnect(this.monitor.fx.input)
      } catch {
        /* déjà déconnecté */
      }
      this.monitor.fx.dispose()
      this.monitor = null
    }
    if (on && this.mic) {
      const fx = createVoiceFx(this.ctx, fxId)
      this.mic.output.connect(fx.input)
      fx.output.connect(this.master)
      this.monitor = { fx, fxId }
    }
  }

  async listInputs() {
    if (!navigator.mediaDevices?.enumerateDevices) return []
    const ds = await navigator.mediaDevices.enumerateDevices()
    return ds.filter((d) => d.kind === 'audioinput')
  }

  /** Son court non enregistré (bips du compte à rebours). */
  beep(freq, dur, vol = 0.25) {
    const ctx = this.ensure()
    const t = ctx.currentTime
    const o = ctx.createOscillator()
    o.type = 'sine'
    o.frequency.value = freq
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, t)
    g.gain.linearRampToValueAtTime(vol, t + 0.01)
    g.gain.setValueAtTime(vol, t + dur - 0.04)
    g.gain.linearRampToValueAtTime(0.0001, t + dur)
    o.connect(g)
    g.connect(this.master)
    o.start(t)
    o.stop(t + dur + 0.05)
  }
}

export const audio = new AudioEngine()
