import fixWebmDuration from 'fix-webm-duration'
import { BroadcastEngine } from '../engine/renderer.js'
import { buildScenario } from '../engine/scenarios.js'
import { audio } from '../audio/audioEngine.js'
import { StadiumSound } from '../audio/stadium.js'
import { createVoiceFx } from '../audio/voiceFx.js'
import { pickMime } from '../lib/media.js'

const PRE_ROLL = 0.08 // les enregistreurs démarrent 80 ms avant l'image : compensé à la relecture
const DUCK_ON = 0.035
const DUCK_LEVEL = 0.32

function rmsPeak(analyser, buf) {
  analyser.getFloatTimeDomainData(buf)
  let sum = 0
  let peak = 0
  for (let i = 0; i < buf.length; i++) {
    const v = buf[i]
    sum += v * v
    const a = v < 0 ? -v : v
    if (a > peak) peak = a
  }
  return [Math.sqrt(sum / buf.length), peak]
}

function startRecorder(stream, mime, bitrate) {
  const opts = mime ? { mimeType: mime } : {}
  if (bitrate) Object.assign(opts, bitrate)
  const rec = new MediaRecorder(stream, opts)
  const chunks = []
  rec.ondataavailable = (e) => {
    if (e.data && e.data.size) chunks.push(e.data)
  }
  const done = new Promise((resolve) => {
    rec.onstop = () => resolve(new Blob(chunks, { type: rec.mimeType || mime || 'application/octet-stream' }))
  })
  rec.start(250)
  return { rec, done, mime: rec.mimeType || mime }
}

async function stopRecorder(r) {
  if (!r) return null
  if (r.rec.state !== 'inactive') r.rec.stop()
  return r.done
}

/**
 * Orchestration d'une "prise" : chargement de l'extrait, compte à rebours, rendu 60 FPS,
 * ambiance stade, micro + filtre, auto-ducking, enregistreurs, relecture d'une prise distante.
 *
 * opts = { clip, mode: 'record'|'playback', commentator, fx, monitor, exportVideo, strings, voice (Promise<AudioBuffer>) }
 */
export class StageController {
  constructor(canvas, opts) {
    this.canvas = canvas
    this.opts = opts
    this.listeners = {}
    this.phase = 'loading'
    this.destroyed = false
    this.raf = 0
    this.loopTimer = 0
    this.timeouts = []
    this.graph = null
    this.duckTarget = 1
    this.hint = null
    this.hintUntil = 0
    this.silentSince = null
    this.clipHits = []
    this.lastTimeEmit = 0
    this.levelSmooth = 0
    this.buf = new Float32Array(1024)
  }

  on(evt, fn) {
    this.listeners[evt] = fn
    return this
  }

  emit(evt, v) {
    this.listeners[evt]?.(v)
  }

  setPhase(p) {
    this.phase = p
    this.emit('phase', p)
  }

  at(ms, fn) {
    const id = setTimeout(() => {
      if (!this.destroyed) fn()
    }, Math.max(0, ms - Date.now()))
    this.timeouts.push(id)
  }

  schedule(fn) {
    if (document.hidden) this.loopTimer = setTimeout(fn, 16)
    else this.raf = requestAnimationFrame(fn)
  }

  // ───────────── Chargement ─────────────

  async load() {
    const { clip } = this.opts
    this.engine = new BroadcastEngine(this.canvas)
    this.engine.setStrings(this.opts.strings)
    this.engine.setCommentator(this.opts.commentator)
    if (clip.kind === 'scenario') {
      this.scenario = buildScenario(clip.scenarioId, clip.seed)
      this.engine.setScenario(this.scenario)
      this.duration = this.scenario.duration
    } else {
      const v = document.createElement('video')
      v.playsInline = true
      v.preload = 'auto'
      v.muted = false
      v.crossOrigin = 'anonymous'
      v.src = clip.url
      await new Promise((resolve, reject) => {
        const to = setTimeout(() => reject(new Error('video_timeout')), 20000)
        v.addEventListener('loadeddata', () => {
          clearTimeout(to)
          resolve()
        }, { once: true })
        v.addEventListener('error', () => {
          clearTimeout(to)
          reject(new Error('video_error'))
        }, { once: true })
      })
      if (this.destroyed) return
      await this.seekVideo(v, clip.start ?? 0)
      this.video = v
      this.engine.setVideo(v, clip)
      this.duration = Math.min(clip.duration, Math.max(1, v.duration - (clip.start ?? 0)))
    }
    await this.engine.ready()
    if (this.destroyed) return
    this.setPhase('idle')
    this.idleLoop()
  }

  seekVideo(v, t) {
    return new Promise((resolve) => {
      if (Math.abs(v.currentTime - t) < 0.01) return resolve()
      const to = setTimeout(resolve, 3000)
      v.addEventListener('seeked', () => {
        clearTimeout(to)
        resolve()
      }, { once: true })
      v.currentTime = t
    })
  }

  idleLoop() {
    const tick = () => {
      if (this.destroyed || (this.phase !== 'idle' && this.phase !== 'countdown')) return
      this.engine.render(0, { idle: true })
      this.schedule(tick)
    }
    tick()
  }

  // ───────────── Graphe audio ─────────────

  buildGraph() {
    const ctx = audio.ensure()
    const g = {}
    g.duck = ctx.createGain()
    g.mixBus = ctx.createGain()
    g.stadiumBus = ctx.createGain()
    g.stadiumBus.gain.value = 0.9
    g.stadiumBus.connect(g.duck)
    g.duck.connect(g.mixBus)
    g.mixBus.connect(audio.master)
    g.stadium = new StadiumSound(ctx, g.stadiumBus)
    g.voiceGain = ctx.createGain()
    g.voiceAnalyser = ctx.createAnalyser()
    g.voiceAnalyser.fftSize = 1024
    g.voiceGain.connect(g.voiceAnalyser)
    g.voiceAnalyser.connect(audio.sink)

    if (this.video) {
      g.videoSrc = ctx.createMediaElementSource(this.video)
      g.videoGain = ctx.createGain()
      g.videoGain.gain.value = 0.85
      g.videoSrc.connect(g.videoGain)
      g.videoGain.connect(g.duck)
    }

    if (this.opts.mode === 'record') {
      if (!audio.mic) throw new Error('no_mic')
      g.fx = createVoiceFx(ctx, this.opts.fx)
      g.micOut = audio.mic.output
      g.micOut.connect(g.fx.input)
      g.fx.output.connect(g.voiceGain)
      g.voiceDest = ctx.createMediaStreamDestination()
      g.voiceGain.connect(g.voiceDest)
      g.rawAnalyser = audio.mic.analyser
      if (this.opts.monitor) g.voiceGain.connect(audio.master)
      if (this.opts.exportVideo) {
        g.mixDest = ctx.createMediaStreamDestination()
        g.mixBus.connect(g.mixDest)
        g.voiceGain.connect(g.mixDest)
      }
    } else {
      g.voiceGain.connect(audio.master)
      g.rawAnalyser = g.voiceAnalyser
    }
    this.graph = g
    this.emit('analyser', g.rawAnalyser)
  }

  teardownGraph() {
    const g = this.graph
    if (!g) return
    this.graph = null
    g.stadium.stop()
    try {
      g.voiceSrc?.stop()
    } catch {
      /* rien */
    }
    if (g.micOut && g.fx) {
      try {
        g.micOut.disconnect(g.fx.input)
      } catch {
        /* déjà déconnecté */
      }
    }
    g.fx?.dispose()
    for (const n of [g.duck, g.mixBus, g.stadiumBus, g.voiceGain, g.voiceAnalyser, g.videoGain, g.videoSrc, g.voiceSrc]) {
      try {
        n?.disconnect()
      } catch {
        /* rien */
      }
    }
  }

  // ───────────── Démarrage ─────────────

  /** atMs = Date.now() local du début du compte à rebours (record) ou de la diffusion (playback). */
  async start(atMs = Date.now()) {
    if (this.phase !== 'idle' || this.destroyed) return
    try {
      this.buildGraph()
    } catch (e) {
      this.emit('error', e.message === 'no_mic' ? 'no_mic' : 'audio')
      return
    }
    this.setPhase('countdown')
    this.graph.stadium.startBed()
    if (this.opts.mode === 'playback' && this.opts.voice) {
      try {
        this.voiceBuffer = await Promise.race([this.opts.voice, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 10000))])
      } catch {
        this.voiceBuffer = null
        this.emit('warn', 'voice_missing')
      }
      if (this.destroyed) return
    }
    if (this.opts.mode === 'record') {
      for (let i = 0; i < 3; i++) {
        this.at(atMs + i * 1000, () => {
          this.emit('count', 3 - i)
          audio.beep(880, 0.12, 0.18)
        })
      }
      this.at(atMs + 3000, () => {
        this.emit('count', 0)
        audio.beep(1320, 0.45, 0.22)
        this.goLive()
      })
    } else {
      this.at(atMs, () => this.goLive())
    }
  }

  goLive() {
    if (this.destroyed || this.phase !== 'countdown' || !this.graph) return
    const ctx = audio.ctx
    const g = this.graph
    const t0 = ctx.currentTime + PRE_ROLL
    this.t0 = t0
    if (this.scenario) g.stadium.playScenario(this.scenario, t0)
    else g.stadium.playAmbient(t0, this.duration)

    if (this.opts.mode === 'record') {
      this.voiceRec = startRecorder(g.voiceDest.stream, pickMime('audio'), { audioBitsPerSecond: 96000 })
      if (this.opts.exportVideo) {
        const vStream = this.canvas.captureStream(60)
        const mixed = new MediaStream([...vStream.getVideoTracks(), ...g.mixDest.stream.getAudioTracks()])
        this.mixRec = startRecorder(mixed, pickMime('video'), { videoBitsPerSecond: 6_000_000, audioBitsPerSecond: 160000 })
        this.mixAudioRec = startRecorder(g.mixDest.stream, pickMime('audio'), { audioBitsPerSecond: 160000 })
        this.canvasStream = vStream
      }
      this.engine.setRecording(true)
    } else if (this.voiceBuffer) {
      g.voiceSrc = ctx.createBufferSource()
      g.voiceSrc.buffer = this.voiceBuffer
      g.voiceSrc.connect(g.voiceGain)
      g.voiceSrc.start(t0, Math.min(PRE_ROLL, this.voiceBuffer.duration))
    }

    if (this.video) {
      this.videoStarted = false
      setTimeout(() => {
        if (this.destroyed) return
        this.video.play().then(
          () => {
            this.videoStarted = true
          },
          () => this.emit('warn', 'video_play')
        )
      }, PRE_ROLL * 1000)
    }
    this.liveStartedAt = performance.now()
    this.setPhase('live')
    this.loop()
  }

  clock() {
    if (this.video) {
      if (!this.videoStarted) return 0
      return Math.max(0, this.video.currentTime - (this.opts.clip.start ?? 0))
    }
    return Math.max(0, audio.ctx.currentTime - this.t0)
  }

  loop() {
    const tick = () => {
      if (this.destroyed || this.phase !== 'live') return
      const T = this.clock()
      this.engine.render(T, {})
      this.audioTick(T)
      const now = performance.now()
      if (now - this.lastTimeEmit > 100) {
        this.lastTimeEmit = now
        this.emit('time', { t: T, duration: this.duration })
      }
      const videoOver = this.video && (this.video.ended || (this.videoStarted && T >= this.duration))
      const stalled = this.video && !this.videoStarted && now - this.liveStartedAt > 5000
      if ((!this.video && T >= this.duration) || videoOver || stalled) {
        this.finish()
        return
      }
      this.schedule(tick)
    }
    this.schedule(tick)
  }

  setHint(h, ms = 1200) {
    const now = performance.now()
    if (h) this.hintUntil = now + ms
    if (h === this.hint) return
    if (!h && now < this.hintUntil) return
    this.hint = h
    this.emit('hint', h)
  }

  audioTick(T) {
    const g = this.graph
    if (!g) return
    const ctx = audio.ctx
    const [vRms] = rmsPeak(g.voiceAnalyser, this.buf)
    // Auto-ducking : la foule baisse quand le commentateur parle
    const target = vRms > DUCK_ON ? DUCK_LEVEL : vRms < DUCK_ON * 0.6 ? 1 : this.duckTarget
    if (target !== this.duckTarget) {
      this.duckTarget = target
      g.duck.gain.setTargetAtTime(target, ctx.currentTime, target < 1 ? 0.04 : 0.45)
      this.emit('duck', target < 1)
    }
    if (this.opts.mode !== 'record') return
    const [rRms, rPeak] = rmsPeak(g.rawAnalyser, this.buf)
    this.levelSmooth = this.levelSmooth * 0.85 + rRms * 0.15
    const now = performance.now()
    if (rPeak >= 0.985) this.clipHits.push(now)
    this.clipHits = this.clipHits.filter((t) => now - t < 500)
    if (rRms < 0.012) {
      if (this.silentSince == null) this.silentSince = now
    } else this.silentSince = null

    if (this.clipHits.length >= 3) {
      this.setHint('saturation', 1400)
      return
    }
    if (this.scenario) {
      const c = this.scenario.climax
      if (T > c - 0.4 && T < c + 2.4 && this.levelSmooth < 0.07) {
        this.setHint(this.scenario.outcome === 'goal' ? 'louder' : 'react', 900)
        return
      }
    }
    if (this.silentSince != null && now - this.silentSince > 3500) {
      this.setHint('silent', 900)
      return
    }
    this.setHint(null)
  }

  // ───────────── Fin ─────────────

  async finish() {
    if (this.phase !== 'live') return
    this.setPhase('finishing')
    this.engine.render(this.duration, {})
    this.engine.setRecording(false)
    this.setHint(null, 0)
    this.hint = null
    this.emit('hint', null)
    const result = { duration: this.duration }
    try {
      if (this.opts.mode === 'record') {
        const [voice, mix, mixAudio] = await Promise.all([stopRecorder(this.voiceRec), stopRecorder(this.mixRec), stopRecorder(this.mixAudioRec)])
        result.voiceBlob = voice
        result.voiceMime = this.voiceRec?.mime
        const ms = Math.round((this.duration + PRE_ROLL) * 1000)
        if (mix) result.mixBlob = mix.type.includes('webm') ? await fixWebmDuration(mix, ms, { logger: false }) : mix
        if (mixAudio) result.mixAudioBlob = mixAudio.type.includes('webm') ? await fixWebmDuration(mixAudio, ms, { logger: false }) : mixAudio
        this.canvasStream?.getTracks().forEach((t) => t.stop())
      }
    } catch (e) {
      result.error = e?.message ?? 'record'
    }
    if (this.destroyed) return
    this.video?.pause()
    this.graph?.stadium.fadeOut(1.2)
    const g = this.graph
    setTimeout(() => {
      if (this.graph === g) this.teardownGraph()
    }, 1500)
    this.setPhase('done')
    this.emit('done', result)
  }

  destroy() {
    this.destroyed = true
    cancelAnimationFrame(this.raf)
    clearTimeout(this.loopTimer)
    for (const t of this.timeouts) clearTimeout(t)
    for (const r of [this.voiceRec, this.mixRec, this.mixAudioRec]) {
      try {
        if (r && r.rec.state !== 'inactive') r.rec.stop()
      } catch {
        /* rien */
      }
    }
    this.canvasStream?.getTracks().forEach((t) => t.stop())
    this.teardownGraph()
    if (this.video) {
      this.video.pause()
      this.video.removeAttribute('src')
      this.video.load()
    }
  }
}
