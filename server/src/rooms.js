import crypto from 'node:crypto'

export const SCENARIO_IDS = ['lucarne', 'contre', 'rate', 'panenka', 'tacle', 'parade', 'absurde']

/** Points bonus par réaction (une seule réaction de chaque type compte par votant et par prise). */
export const REACTIONS = { frissons: 3, rouge: 1, legendaire: 5, horsjeu: -1 }

export const LIMITS = {
  MAX_PLAYERS: 8,
  MAX_TAKE_BYTES: 10 * 1024 * 1024,
  MAX_VIDEO_BYTES: 150 * 1024 * 1024,
  MAX_NAME: 18
}

const TIMING = {
  PREPARE_TIMEOUT: 15000, // temps max pour que tout le monde charge l'extrait
  PRE_ROLL: 1500, // délai entre "tout le monde est prêt" et le début du compte à rebours
  COUNTDOWN: 3000, // 3... 2... 1...
  UPLOAD_GRACE: 20000, // marge pour l'envoi des prises
  PLAYBACK_LEAD: 2800, // carton "AU MICRO : X" avant chaque diffusion
  PLAYBACK_TAIL: 1200,
  VOTE: 12000,
  VOTE_EMPTY: 2500,
  RESULTS: 9000,
  LOBBY_DROP: 20000,
  EMPTY_ROOM: 120000
}

const COLORS = ['#00E676', '#FFD700', '#FF5252', '#40C4FF', '#E040FB', '#FF9100', '#B2FF59', '#F5F5F5']
const CODE_WORDS = ['BUT', 'GOL', 'VAR', 'PEN', 'TIR', 'CSC', 'LOB', 'TAC', 'COR', 'ZAP', 'OLE', 'MUR']

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)]

function shuffle(arr) {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

export function sanitizeName(n) {
  const s = String(n ?? '')
    .replace(/[\u0000-\u001f<>]/g, '')
    .trim()
    .slice(0, LIMITS.MAX_NAME)
  return s || 'Anonyme'
}

export function normalizeCode(raw) {
  const s = String(raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  const m = /^([A-Z]{3})(\d{2,3})$/.exec(s)
  return m ? `${m[1]}-${m[2]}` : s
}

export function generateCode(rooms) {
  for (let i = 0; i < 400; i++) {
    const c = `${pick(CODE_WORDS)}-${String(Math.floor(Math.random() * 100)).padStart(2, '0')}`
    if (!rooms.has(c)) return c
  }
  for (;;) {
    const c = `${pick(CODE_WORDS)}-${String(Math.floor(Math.random() * 1000)).padStart(3, '0')}`
    if (!rooms.has(c)) return c
  }
}

/** Stockage mémoire des prises audio et vidéos importées (rattachées à un salon). */
export class BlobStore {
  constructor() {
    this.items = new Map()
  }
  put(buf, mime, owner) {
    const id = crypto.randomBytes(9).toString('base64url')
    this.items.set(id, { buf, mime, owner, created: Date.now() })
    return id
  }
  get(id) {
    return this.items.get(id)
  }
  delete(id) {
    this.items.delete(id)
  }
  dropOwner(owner, keep = () => false) {
    for (const [id, b] of this.items) if (b.owner === owner && !keep(id, b)) this.items.delete(id)
  }
}

function validateClip(c, store, code) {
  if (!c || typeof c !== 'object') return null
  const duration = Number(c.duration)
  if (c.kind === 'scenario') {
    if (!SCENARIO_IDS.includes(c.scenarioId)) return null
    if (!(duration >= 5 && duration <= 20)) return null
    return { kind: 'scenario', scenarioId: c.scenarioId, seed: Number(c.seed) >>> 0, duration }
  }
  if (c.kind === 'video') {
    const m = /^\/media\/([\w-]+)$/.exec(String(c.url ?? ''))
    if (!m) return null
    const blob = store.get(m[1])
    if (!blob || blob.owner !== code) return null
    if (!(duration >= 2 && duration <= 15.5)) return null
    const start = Math.max(0, Number(c.start) || 0)
    return { kind: 'video', url: c.url, start, duration, name: String(c.name ?? '').slice(0, 60) }
  }
  return null
}

export class Room {
  constructor(code, io, store, onDispose) {
    this.code = code
    this.io = io
    this.store = store
    this.onDispose = onDispose
    this.disposed = false
    this.players = new Map()
    this.hostId = null
    this.phase = 'lobby'
    this.settings = { rounds: 3 }
    this.round = 0
    this.clip = null
    this.startAt = null
    this.deadline = null
    this.ready = new Set()
    this.participants = new Set()
    this.takes = new Map()
    this.order = []
    this.index = -1
    this.playStartAt = null
    this.votes = new Map()
    this.reactLedger = new Set()
    this.reactCounts = this.emptyReactions()
    this.roundResults = []
    this.timer = null
    this.emptyTimer = null
    this.dropTimers = new Map()
  }

  get channel() {
    return `room:${this.code}`
  }

  emptyReactions() {
    return Object.fromEntries(Object.keys(REACTIONS).map((k) => [k, 0]))
  }

  connectedPlayers() {
    return [...this.players.values()].filter((p) => p.connected)
  }

  isHost(id) {
    return id === this.hostId
  }

  // ───────────── Présence ─────────────

  join(socket, clientId, name) {
    let p = this.players.get(clientId)
    if (!p) {
      if (this.players.size >= LIMITS.MAX_PLAYERS) return { error: 'room_full' }
      const used = new Set([...this.players.values()].map((x) => x.color))
      p = {
        id: clientId,
        name,
        color: COLORS.find((c) => !used.has(c)) ?? pick(COLORS),
        score: 0,
        roundPoints: 0,
        connected: true,
        micOk: false,
        socketId: socket.id,
        joinedAt: Date.now()
      }
      this.players.set(clientId, p)
    } else {
      p.connected = true
      p.socketId = socket.id
      p.name = name || p.name
    }
    clearTimeout(this.dropTimers.get(clientId))
    this.dropTimers.delete(clientId)
    clearTimeout(this.emptyTimer)
    this.emptyTimer = null
    if (!this.hostId || !this.players.get(this.hostId)?.connected) this.hostId = clientId
    socket.join(this.channel)
    socket.data.code = this.code
    socket.data.clientId = clientId
    this.broadcast()
    return { ok: true }
  }

  leave(clientId) {
    if (!this.players.has(clientId)) return
    this.players.delete(clientId)
    clearTimeout(this.dropTimers.get(clientId))
    this.dropTimers.delete(clientId)
    if (this.players.size === 0) {
      this.dispose()
      return
    }
    if (this.hostId === clientId) this.reassignHost()
    this.checkProgress()
    this.broadcast()
  }

  disconnect(clientId) {
    const p = this.players.get(clientId)
    if (!p) return
    p.connected = false
    if (this.hostId === clientId) this.reassignHost()
    if (this.phase === 'lobby') {
      this.dropTimers.set(
        clientId,
        setTimeout(() => {
          const still = this.players.get(clientId)
          if (still && !still.connected) this.leave(clientId)
        }, TIMING.LOBBY_DROP)
      )
    }
    if (this.connectedPlayers().length === 0) {
      clearTimeout(this.emptyTimer)
      this.emptyTimer = setTimeout(() => this.dispose(), TIMING.EMPTY_ROOM)
    } else {
      this.checkProgress()
    }
    this.broadcast()
  }

  reassignHost() {
    const next = this.connectedPlayers().sort((a, b) => a.joinedAt - b.joinedAt)[0]
    if (next) this.hostId = next.id
  }

  // ───────────── Minuteur ─────────────

  setTimer(ms, fn) {
    clearTimeout(this.timer)
    this.deadline = Date.now() + ms
    this.timer = setTimeout(() => {
      this.timer = null
      fn()
    }, ms)
  }

  clearTimer() {
    clearTimeout(this.timer)
    this.timer = null
    this.deadline = null
  }

  // ───────────── Lobby ─────────────

  setSettings(id, s) {
    if (!this.isHost(id) || this.phase !== 'lobby') return
    const rounds = Number(s?.rounds)
    if (rounds === 3 || rounds === 5) this.settings.rounds = rounds
    this.broadcast()
  }

  setMic(id, ok) {
    const p = this.players.get(id)
    if (!p) return
    p.micOk = !!ok
    this.broadcast()
  }

  startGame(id) {
    if (!this.isHost(id) || this.phase !== 'lobby') return
    for (const p of this.players.values()) {
      p.score = 0
      p.roundPoints = 0
    }
    this.round = 0
    this.nextRound()
  }

  // ───────────── Manche ─────────────

  nextRound() {
    for (const t of this.takes.values()) this.store.delete(t.audioId)
    this.round += 1
    this.clip = null
    this.takes = new Map()
    this.ready = new Set()
    this.participants = new Set()
    this.roundResults = []
    this.order = []
    this.index = -1
    this.startAt = null
    for (const p of this.players.values()) p.roundPoints = 0
    this.phase = 'pick'
    this.clearTimer()
    this.broadcast()
  }

  pickClip(id, clip) {
    if (!this.isHost(id)) return { error: 'not_host' }
    if (this.phase !== 'pick') return { error: 'bad_phase' }
    const c = validateClip(clip, this.store, this.code)
    if (!c) return { error: 'bad_clip' }
    this.clip = c
    this.phase = 'prepare'
    this.ready = new Set()
    this.setTimer(TIMING.PREPARE_TIMEOUT, () => this.beginRecording())
    this.broadcast()
    return { ok: true }
  }

  clipReady(id) {
    if (this.phase !== 'prepare') return
    this.ready.add(id)
    this.checkProgress()
    this.broadcast()
  }

  beginRecording() {
    if (this.phase !== 'prepare') return
    this.phase = 'recording'
    this.participants = new Set(this.connectedPlayers().map((p) => p.id))
    this.startAt = Date.now() + TIMING.PRE_ROLL
    const total = TIMING.PRE_ROLL + TIMING.COUNTDOWN + this.clip.duration * 1000 + TIMING.UPLOAD_GRACE
    this.setTimer(total, () => this.beginPlayback())
    this.broadcast()
  }

  uploadTake(id, round, buf, mime) {
    if (this.phase !== 'recording' || round !== this.round) return { error: 'late' }
    if (!this.participants.has(id)) return { error: 'not_participant' }
    if (buf.length > LIMITS.MAX_TAKE_BYTES) return { error: 'too_large' }
    if (buf.length < 64) return { error: 'empty' }
    const previous = this.takes.get(id)
    if (previous) this.store.delete(previous.audioId)
    const audioId = this.store.put(buf, mime, this.code)
    this.takes.set(id, { audioId, audioUrl: `/audio/${audioId}` })
    this.checkProgress()
    this.broadcast()
    return { ok: true }
  }

  checkProgress() {
    if (this.phase === 'prepare') {
      const connected = this.connectedPlayers()
      if (connected.length && connected.every((p) => this.ready.has(p.id))) this.beginRecording()
    } else if (this.phase === 'recording') {
      const expected = [...this.participants].filter((pid) => this.players.get(pid)?.connected)
      if (expected.every((pid) => this.takes.has(pid))) this.setTimer(700, () => this.beginPlayback())
    } else if (this.phase === 'vote') {
      const eligible = this.eligibleVoters()
      if (eligible.every((p) => this.votes.has(p.id))) this.setTimer(500, () => this.finishVote())
    }
  }

  beginPlayback() {
    if (this.phase !== 'recording') return
    this.order = shuffle([...this.takes.keys()])
    this.index = -1
    this.nextTake()
  }

  nextTake() {
    this.index += 1
    if (this.index >= this.order.length) {
      this.phase = 'results'
      this.setTimer(TIMING.RESULTS, () => this.afterResults())
      this.broadcast()
      return
    }
    this.phase = 'playback'
    this.votes = new Map()
    this.reactLedger = new Set()
    this.reactCounts = this.emptyReactions()
    this.playStartAt = Date.now() + TIMING.PLAYBACK_LEAD
    this.setTimer(TIMING.PLAYBACK_LEAD + this.clip.duration * 1000 + TIMING.PLAYBACK_TAIL, () => this.beginVote())
    this.broadcast()
  }

  beginVote() {
    if (this.phase !== 'playback') return
    this.phase = 'vote'
    const eligible = this.eligibleVoters()
    this.setTimer(eligible.length ? TIMING.VOTE : TIMING.VOTE_EMPTY, () => this.finishVote())
    this.broadcast()
  }

  eligibleVoters() {
    const owner = this.order[this.index]
    return this.connectedPlayers().filter((p) => p.id !== owner)
  }

  vote(id, stars) {
    if (this.phase !== 'vote') return
    const owner = this.order[this.index]
    if (id === owner || !this.players.has(id)) return
    const s = Math.round(Number(stars))
    if (!(s >= 1 && s <= 5)) return
    this.votes.set(id, s)
    this.checkProgress()
    this.broadcast()
  }

  react(id, type) {
    if (!(this.phase === 'playback' || this.phase === 'vote')) return
    if (!Object.hasOwn(REACTIONS, type)) return
    const p = this.players.get(id)
    if (!p) return
    this.io.to(this.channel).emit('reaction', { id: crypto.randomUUID(), type, from: p.name, color: p.color })
    const owner = this.order[this.index]
    if (id === owner) return
    const key = `${id}:${type}`
    if (!this.reactLedger.has(key)) {
      this.reactLedger.add(key)
      this.reactCounts[type] += 1
    }
  }

  finishVote() {
    if (this.phase !== 'vote') return
    const ownerId = this.order[this.index]
    const owner = this.players.get(ownerId)
    const stars = [...this.votes.values()]
    const sum = stars.reduce((a, b) => a + b, 0)
    const bonus = Object.entries(this.reactCounts).reduce((acc, [k, n]) => acc + REACTIONS[k] * n, 0)
    const points = Math.max(0, sum * 10 + bonus)
    if (owner) {
      owner.score += points
      owner.roundPoints += points
    }
    this.roundResults.push({
      ownerId,
      name: owner?.name ?? '?',
      color: owner?.color ?? '#999',
      avgStars: stars.length ? Math.round((sum / stars.length) * 100) / 100 : 0,
      votes: stars.length,
      points,
      reactions: { ...this.reactCounts }
    })
    this.nextTake()
  }

  afterResults() {
    if (this.phase !== 'results') return
    if (this.round >= this.settings.rounds) {
      this.phase = 'podium'
      this.clearTimer()
      this.broadcast()
    } else {
      this.nextRound()
    }
  }

  playAgain(id) {
    if (!this.isHost(id) || this.phase !== 'podium') return
    for (const t of this.takes.values()) this.store.delete(t.audioId)
    this.store.dropOwner(this.code)
    this.phase = 'lobby'
    this.round = 0
    this.clip = null
    this.takes = new Map()
    this.order = []
    this.index = -1
    this.roundResults = []
    for (const p of this.players.values()) {
      p.score = 0
      p.roundPoints = 0
    }
    this.clearTimer()
    this.broadcast()
  }

  /** L'hôte peut forcer la phase suivante (joueur bloqué, réseau lent…). */
  skip(id) {
    if (!this.isHost(id)) return
    switch (this.phase) {
      case 'prepare':
        this.beginRecording()
        break
      case 'recording':
        this.clearTimer()
        this.beginPlayback()
        break
      case 'playback':
        this.beginVote()
        break
      case 'vote':
        this.finishVote()
        break
      case 'results':
        this.afterResults()
        break
      default:
        break
    }
  }

  // ───────────── Diffusion de l'état ─────────────

  snapshot() {
    const inPlay = this.phase === 'playback' || this.phase === 'vote'
    const ownerId = this.order[this.index]
    const eligible = inPlay ? this.eligibleVoters() : []
    return {
      code: this.code,
      hostId: this.hostId,
      phase: this.phase,
      round: this.round,
      totalRounds: this.settings.rounds,
      settings: this.settings,
      serverNow: Date.now(),
      deadline: this.deadline,
      clip: this.clip,
      startAt: this.phase === 'recording' ? this.startAt : null,
      players: [...this.players.values()].map((p) => ({
        id: p.id,
        name: p.name,
        color: p.color,
        score: p.score,
        roundPoints: p.roundPoints,
        connected: p.connected,
        micOk: p.micOk,
        ready: this.ready.has(p.id),
        participant: this.participants.has(p.id),
        uploaded: this.takes.has(p.id),
        voted: this.votes.has(p.id)
      })),
      playback: inPlay
        ? {
            index: this.index,
            total: this.order.length,
            ownerId,
            audioUrl: this.takes.get(ownerId)?.audioUrl ?? null,
            startAt: this.playStartAt,
            votes: this.votes.size,
            eligible: eligible.length
          }
        : null,
      takes: inPlay ? this.order.map((id) => ({ ownerId: id, audioUrl: this.takes.get(id)?.audioUrl })) : [],
      results: this.roundResults
    }
  }

  broadcast() {
    if (this.disposed) return
    this.io.to(this.channel).emit('room_state', this.snapshot())
  }

  dispose() {
    if (this.disposed) return
    this.disposed = true
    this.clearTimer()
    clearTimeout(this.emptyTimer)
    for (const t of this.dropTimers.values()) clearTimeout(t)
    this.io.to(this.channel).emit('room_closed')
    this.io.in(this.channel).socketsLeave(this.channel)
    this.onDispose?.()
  }
}
