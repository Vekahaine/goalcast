import { makeRng } from '../lib/rng.js'

/**
 * Générateur d'actions tactiques.
 * Coordonnées monde en mètres : x ∈ [0,105] (longueur, l'équipe "home" attaque vers x=105),
 * y ∈ [0,68] (largeur, y=0 = tribune d'en face, y=68 = côté caméra), z = hauteur.
 * Chaque scénario est 100 % déterministe à partir de (id, seed) : tous les joueurs d'un salon
 * voient exactement la même action.
 */

export const PITCH = { L: 105, W: 68, GY1: 30.34, GY2: 37.66, GH: 2.44 }
export const SCENARIO_IDS = ['lucarne', 'contre', 'rate', 'panenka', 'tacle', 'parade', 'absurde']
export const SCENARIO_ICONS = {
  lucarne: '🚀',
  contre: '⚡',
  rate: '🤦',
  panenka: '🥄',
  tacle: '🟥',
  parade: '🧤',
  absurde: '🤡'
}
export const REPLAY_WIPE = 0.8

const TEAM_NAMES = [
  { name: 'Néon FC', short: 'NFC' },
  { name: 'AS Tonnerre', short: 'AST' },
  { name: 'Olympique Comète', short: 'OCO' },
  { name: 'Racing Orage', short: 'ROR' },
  { name: 'Sporting Lumière', short: 'SLU' },
  { name: 'Dynamo Croissant', short: 'DCR' },
  { name: 'Real Pétanque', short: 'RPE' },
  { name: 'Inter Banlieue', short: 'IBA' },
  { name: 'FC Galaxie', short: 'FCG' },
  { name: 'Atlético Baguette', short: 'ATB' },
  { name: 'Union Saint-Micro', short: 'USM' },
  { name: 'Stade Cabine', short: 'STC' }
]
const HOME_KITS = [
  { shirt: '#F4F6F8', trim: '#00E676', shorts: '#0B0F19', socks: '#F4F6F8' },
  { shirt: '#4FC3F7', trim: '#FFFFFF', shorts: '#FFFFFF', socks: '#0277BD' },
  { shirt: '#FFD600', trim: '#0B0F19', shorts: '#0B0F19', socks: '#FFD600' }
]
const AWAY_KITS = [
  { shirt: '#E53935', trim: '#FFD700', shorts: '#FFFFFF', socks: '#B71C1C' },
  { shirt: '#7E57C2', trim: '#FFFFFF', shorts: '#311B92', socks: '#7E57C2' },
  { shirt: '#263238', trim: '#FF6D00', shorts: '#263238', socks: '#FF6D00' }
]
const KEEPER_KITS = {
  home: { shirt: '#FF9100', trim: '#0B0F19', shorts: '#0B0F19', socks: '#FF9100', gloves: '#FFFFFF' },
  away: { shirt: '#00E5FF', trim: '#0B0F19', shorts: '#006064', socks: '#00E5FF', gloves: '#FFEB3B' }
}
const REF_KIT = { shirt: '#151515', trim: '#FFD700', shorts: '#151515', socks: '#151515' }
const SKINS = ['#F1C27D', '#E0AC69', '#C68642', '#8D5524', '#FFDBAC', '#A0662F', '#5C3A1E']
const HAIRS = ['#1B1B1B', '#3B2314', '#6D4C2F', '#C9A15B', '#2A1A0E', '#0E0E0E', '#B33A1F']

const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
const clamp01 = (v) => clamp(v, 0, 1)
const smooth = (v) => {
  const x = clamp01(v)
  return x * x * (3 - 2 * x)
}

/** Interpolation d'Hermite cubique tenant compte du temps (vitesse continue, arrêts nets). */
function hermitePath(keys) {
  const n = keys.length
  const still = (a, b) => a && b && Math.hypot(a[1] - b[1], a[2] - b[2]) < 0.05
  const tang = keys.map((k, i) => {
    const prev = keys[i - 1]
    const next = keys[i + 1]
    if (n === 1 || !next) return [0, 0]
    if (still(prev, k) || still(k, next)) return [0, 0]
    if (!prev) return [(next[1] - k[1]) / (next[0] - k[0]), (next[2] - k[2]) / (next[0] - k[0])]
    const dt = next[0] - prev[0]
    return [(next[1] - prev[1]) / dt, (next[2] - prev[2]) / dt]
  })
  return (t) => {
    if (t <= keys[0][0]) return { x: keys[0][1], y: keys[0][2] }
    if (t >= keys[n - 1][0]) return { x: keys[n - 1][1], y: keys[n - 1][2] }
    let i = 0
    while (i < n - 2 && t > keys[i + 1][0]) i++
    const a = keys[i]
    const b = keys[i + 1]
    const dt = b[0] - a[0]
    const s = (t - a[0]) / dt
    const s2 = s * s
    const s3 = s2 * s
    const h00 = 2 * s3 - 3 * s2 + 1
    const h10 = s3 - 2 * s2 + s
    const h01 = -2 * s3 + 3 * s2
    const h11 = s3 - s2
    return {
      x: h00 * a[1] + h10 * dt * tang[i][0] + h01 * b[1] + h11 * dt * tang[i + 1][0],
      y: h00 * a[2] + h10 * dt * tang[i][1] + h01 * b[2] + h11 * dt * tang[i + 1][1]
    }
  }
}

function velOf(path, t) {
  const a = path(Math.max(0, t - 0.04))
  const b = path(t + 0.04)
  const dt = t - 0.04 < 0 ? t + 0.04 : 0.08
  return { x: (b.x - a.x) / dt, y: (b.y - a.y) / dt }
}

class Builder {
  constructor(seed) {
    this.r = makeRng(seed)
    this.players = []
    this.segs = []
    this.events = []
    this.count = 0
    this.homeKit = this.r.pick(HOME_KITS)
    this.awayKit = this.r.pick(AWAY_KITS)
    const h = this.r.int(0, TEAM_NAMES.length - 1)
    let a = this.r.int(0, TEAM_NAMES.length - 2)
    if (a >= h) a += 1
    this.homeTeam = { ...TEAM_NAMES[h], color: this.homeKit.shirt }
    this.awayTeam = { ...TEAM_NAMES[a], color: this.awayKit.shirt }
  }

  J(v, amt) {
    return v + this.r.range(-amt, amt)
  }

  add(team, num, keys, o = {}) {
    const p = {
      id: `p${this.count++}`,
      team,
      num,
      keeper: !!o.keeper,
      keys,
      poses: [],
      skin: this.r.pick(SKINS),
      hair: this.r.pick(HAIRS),
      bald: this.r.bool(0.12),
      face: o.face ?? (team === 'home' ? 1 : -1)
    }
    p.path = o.path ?? hermitePath(keys)
    this.players.push(p)
    return p
  }

  /** Joueur "de remplissage" qui suit le jeu (bloc équipe qui coulisse avec le ballon). */
  follower(team, num, bx, by, o = {}) {
    const k = o.k ?? 0.5
    const ky = o.ky ?? 0.25
    const refX = o.refX ?? 75
    const ph = this.r.range(0, Math.PI * 2)
    const w = this.r.range(0.6, 1.3)
    const amp = o.amp ?? 1.2
    const path = (t) => {
      const b = this.ballRaw(t)
      return {
        x: clamp(bx + k * (b.x - refX) + Math.sin(t * w + ph) * amp, 1, 104),
        y: clamp(by + ky * (b.y - 34) + Math.cos(t * w * 0.8 + ph) * amp * 0.7, 1, 67)
      }
    }
    return this.add(team, num, null, { ...o, path })
  }

  referee(bx, by) {
    return this.follower('ref', 0, bx, by, { k: 0.65, ky: 0.3, amp: 0.8 })
  }

  pose(p, t, name, o = {}) {
    p.poses.push({ t, name, o })
  }

  feet(p, t0, t1) {
    this.segs.push({ type: 'feet', t0, t1, p })
  }

  fly(t0, t1, to, o = {}) {
    this.segs.push({
      type: 'fly',
      t0,
      t1,
      to: { x: to.x, y: to.y, z: to.z ?? 0 },
      from: o.from ? { z: 0, ...o.from } : null,
      peak: o.peak ?? 0,
      curve: o.curve ?? 0,
      roll: !!o.roll
    })
  }

  hold(p, t0, t1, z = 1.15, ox = -0.3) {
    this.segs.push({ type: 'hold', t0, t1, p, z, ox })
  }

  ev(t, type, data = {}) {
    this.events.push({ t, type, ...data })
  }

  at(p, t, lead = 0.5) {
    const q = p.path(t)
    const v = velOf(p.path, t)
    const sp = Math.hypot(v.x, v.y)
    const d = sp > 0.3 ? { x: v.x / sp, y: v.y / sp } : { x: p.face, y: 0 }
    return { x: q.x + d.x * lead, y: q.y + d.y * lead, z: 0 }
  }

  evalSeg(s, t) {
    if (s.type === 'feet') {
      const tt = Math.min(t, s.t1)
      const q = s.p.path(tt)
      const v = velOf(s.p.path, tt)
      const sp = Math.hypot(v.x, v.y)
      const d = sp > 0.3 ? { x: v.x / sp, y: v.y / sp } : { x: s.p.face, y: 0 }
      const lead = 0.5 + 0.28 * Math.sin(tt * 11) * Math.min(1, sp / 4)
      return { x: q.x + d.x * lead, y: q.y + d.y * lead, z: 0 }
    }
    if (s.type === 'hold') {
      const q = s.p.path(Math.min(t, s.t1))
      return { x: q.x + s.ox, y: q.y, z: s.z }
    }
    const u = clamp01((t - s.t0) / (s.t1 - s.t0))
    const e = s.roll ? 1 - Math.pow(1 - u, 1.8) : u
    const dx = s.to.x - s.from.x
    const dy = s.to.y - s.from.y
    const len = Math.hypot(dx, dy) || 1
    const bend = s.curve * 4 * e * (1 - e)
    return {
      x: s.from.x + dx * e + (-dy / len) * bend,
      y: s.from.y + dy * e + (dx / len) * bend,
      z: s.from.z + (s.to.z - s.from.z) * e + s.peak * 4 * e * (1 - e)
    }
  }

  ballRaw(t) {
    const segs = this.segs
    if (!segs.length) return { x: 52.5, y: 34, z: 0 }
    let seg = segs[0]
    for (const s of segs) {
      if (s.t0 <= t) seg = s
      else break
    }
    return this.evalSeg(seg, t)
  }

  /** Joueurs statiques de décor (ex. : joueurs à l'entrée de la surface lors d'un penalty). */
  statics(team, list) {
    for (const [num, x, y] of list) {
      const ph = this.r.range(0, 6.28)
      const px = x + this.r.range(-0.4, 0.4)
      const py = y + this.r.range(-0.4, 0.4)
      this.add(team, num, null, { path: (t) => ({ x: px + Math.sin(t * 0.7 + ph) * 0.25, y: py + Math.cos(t * 0.5 + ph) * 0.2 }) })
    }
  }

  finalize(meta) {
    this.segs.sort((a, b) => a.t0 - b.t0)
    for (let i = 0; i < this.segs.length; i++) {
      const s = this.segs[i]
      if (s.type === 'fly' && !s.from) s.from = i > 0 ? this.evalSeg(this.segs[i - 1], s.t0) : { ...s.to }
    }
    this.events.sort((a, b) => a.t - b.t)
    const mirror = meta.noMirror ? false : this.r.bool()
    const my = (y) => (mirror ? PITCH.W - y : y)

    const ball = (t) => {
      const b = this.ballRaw(t)
      return { x: b.x, y: my(b.y), z: b.z }
    }

    const kitFor = (p) => {
      if (p.team === 'ref') return REF_KIT
      if (p.keeper) return KEEPER_KITS[p.team]
      return p.team === 'home' ? this.homeKit : this.awayKit
    }

    const players = this.players.map((p) => {
      const poses = p.poses
        .slice()
        .sort((a, b) => a.t - b.t)
        .map((ps) => ({ ...ps, o: mirror && ps.o.dir ? { ...ps.o, dir: -ps.o.dir } : ps.o }))
      const pos = (t) => {
        const q = p.path(t)
        return { x: q.x, y: my(q.y) }
      }
      return {
        id: p.id,
        team: p.team,
        num: p.num,
        keeper: p.keeper,
        kit: kitFor(p),
        skin: p.skin,
        hair: p.hair,
        bald: p.bald,
        face: p.face,
        pos,
        vel: (t) => velOf(pos, t),
        pose: (t) => {
          let cur = null
          for (const ps of poses) {
            if (ps.t <= t) cur = ps
            else break
          }
          return cur ? { name: cur.name, since: t - cur.t, o: cur.o } : { name: 'auto', since: t, o: {} }
        }
      }
    })

    const events = this.events.map((e) => (e.y != null ? { ...e, y: my(e.y) } : e))
    const big = ['goal', 'post', 'save', 'card', 'tackle', 'miss', 'bonk']
    const tension =
      meta.tension ??
      ((t) => {
        const b = this.ballRaw(t)
        let v = 0.16 + 0.72 * smooth((b.x - 48) / 52)
        for (const e of events) {
          if (big.includes(e.type) && t >= e.t) v = Math.max(v, 0.95 * Math.exp(-(t - e.t) * 0.3))
        }
        return clamp01(v)
      })

    const replayLen = (meta.replay.to - meta.replay.from) / meta.replay.speed
    return {
      id: meta.id,
      seed: meta.seed,
      mirror,
      teams: { home: this.homeTeam, away: this.awayTeam },
      kits: { home: this.homeKit, away: this.awayKit },
      players,
      ball,
      events,
      mainEnd: meta.mainEnd,
      replay: meta.replay,
      duration: meta.mainEnd + REPLAY_WIPE + replayLen + 0.6,
      climax: meta.climax,
      outcome: meta.outcome,
      clockStart: meta.clock,
      clockFixed: !!meta.clockFixed,
      score0: meta.score0 ?? [this.r.int(0, 2), this.r.int(0, 2)],
      tension,
      zoom: meta.zoom ?? 1.25,
      fixedX: meta.fixedX ?? null,
      tagline: meta.tagline ?? null
    }
  }
}

/** Temps du clip → temps de l'action (gère le ralenti "REPLAY"). */
export function mapTime(sc, T) {
  if (T < sc.mainEnd) return { a: Math.max(0, T), phase: 'main', wipe: 0 }
  const w = T - sc.mainEnd
  if (w < REPLAY_WIPE) {
    return { a: w < REPLAY_WIPE / 2 ? T : sc.replay.from, phase: 'wipe', wipe: w / REPLAY_WIPE }
  }
  const a = sc.replay.from + (w - REPLAY_WIPE) * sc.replay.speed
  if (a <= sc.replay.to) return { a, phase: 'replay', wipe: 0 }
  return { a: sc.replay.to, phase: 'end', wipe: 0 }
}

// ───────────────────────── Scénarios ─────────────────────────

function lucarne(b) {
  const r = b.r
  const corner = r.bool() ? PITCH.GY1 + 0.55 : PITCH.GY2 - 0.55
  const cs = Math.sign(corner - 34)
  const sh = b.add('home', r.pick([8, 10, 14, 23]), [
    [0, b.J(70, 1), b.J(44, 2)],
    [2.3, 73, 40],
    [3.3, b.J(75, 0.5), 37.2],
    [3.75, 75.6, 36.6],
    [4.3, 77.5, 36.4],
    [5.4, 86, 42],
    [8.6, b.J(97, 1), 61]
  ])
  const pm = b.add('home', r.pick([6, 5, 17]), [
    [0, 57, 25],
    [1.6, 64.5, 28.5],
    [3, 68, 30],
    [5.2, 72, 33],
    [8.6, 92, 56]
  ])
  const gk = b.add(
    'away',
    1,
    [
      [0, 103.2, 34],
      [3.6, 103.4, 34 + (corner - 34) * 0.15],
      [4.05, 103.5, 34 + (corner - 34) * 0.3],
      [4.65, 103.7, corner - cs * 0.9],
      [6, 103.8, corner - cs * 1.1],
      [8.6, 103.5, corner - cs * 1.2]
    ],
    { keeper: true }
  )
  b.pose(gk, 0, 'crouch')
  b.pose(gk, 4.15, 'dive', { dir: cs, h: 1.5 })
  b.pose(gk, 5.6, 'lie')
  b.pose(gk, 7.4, 'stand')
  const d1 = b.add('away', 4, [
    [0, 86, 31],
    [3.2, 82, 34.5],
    [3.85, 79.4, 35.6],
    [5, 80, 36]
  ])
  b.pose(d1, 3.6, 'slide')
  b.pose(d1, 4.6, 'lie')
  b.pose(d1, 6.2, 'stand')
  b.add('away', 5, [
    [0, 85, 41],
    [3.5, 83, 40.5],
    [6, 85, 40]
  ])
  b.follower('home', 9, 86, 24, { k: 0.4 })
  b.follower('home', 11, 66, 52, { k: 0.5 })
  b.follower('away', 2, 90, 46, { k: 0.3 })
  b.follower('away', 3, 89, 22, { k: 0.3 })
  b.follower('away', 6, 76, 26, { k: 0.5 })
  b.referee(64, 30)

  b.feet(pm, 0, 1.6)
  b.ev(1.6, 'pass')
  b.fly(1.6, 2.35, b.at(sh, 2.35, 0.4), { roll: true })
  b.feet(sh, 2.35, 3.75)
  b.pose(sh, 3.6, 'kick')
  b.ev(3.75, 'shot', { power: 1 })
  b.fly(3.75, 4.85, { x: 105.25, y: corner, z: b.J(2.05, 0.12) }, { peak: b.J(1.6, 0.3), curve: -cs * b.J(2.4, 0.6) })
  b.ev(4.85, 'goal', { team: 'home' })
  b.fly(4.85, 5.5, { x: 106.6, y: corner, z: 0 }, { peak: 0.1 })
  b.pose(sh, 5.0, 'celebrate')
  b.pose(pm, 5.3, 'celebrate')

  return {
    mainEnd: 8.6,
    replay: { from: 3.2, to: 5.3, speed: 0.5 },
    climax: 4.85,
    outcome: 'goal',
    clock: 89 * 60 + r.int(5, 50),
    zoom: 1.25
  }
}

function contre(b) {
  const r = b.r
  const target = r.pick([31.6, 36.3])
  const ts = Math.sign(target - 34)
  const a7 = b.add('home', 7, [
    [0, 47, 34],
    [1.5, 58, 34.5],
    [3, b.J(71, 1), 34],
    [4.2, 79, 33.5],
    [6, 88, 33],
    [6.6, 90, 33.4],
    [8.8, 96.5, 27.5]
  ])
  const a11 = b.add('home', 11, [
    [0, 46, b.J(47, 1.5)],
    [1.5, 57, 47],
    [3, 68, 46],
    [3.8, b.J(77.5, 0.6), 44.5],
    [5.0, b.J(88, 0.6), 41.5],
    [6, 92, 40],
    [8.8, 97.5, 29.5]
  ])
  const a9 = b.add('home', 9, [
    [0, 46, b.J(22, 1.5)],
    [1.5, 57, 23],
    [3, 68, 25],
    [4.2, 80, 27.5],
    [5.3, b.J(91, 0.4), 31],
    [5.65, 93.3, 31.8],
    [6.3, 95.5, 31.5],
    [8.8, 97, 28.4]
  ])
  const d4 = b.add('away', 4, [
    [0, 82, 35],
    [2, 81, 35],
    [3.5, 80, 38],
    [4.5, 84, 40],
    [5.2, 87.4, 40.5],
    [5.8, 89.3, 38],
    [7, 89.5, 37.8]
  ])
  b.pose(d4, 5.2, 'slide')
  b.pose(d4, 5.9, 'lie')
  b.pose(d4, 7.4, 'stand')
  const gk = b.add(
    'away',
    1,
    [
      [0, 103, 34],
      [4.8, 101.5, 36],
      [5.4, 101, 35],
      [5.6, 101.1, 34],
      [6.2, 101.3, 34 - ts * 2.2],
      [8.8, 101.5, 34 - ts * 2.4]
    ],
    { keeper: true }
  )
  b.pose(gk, 0, 'crouch')
  b.pose(gk, 5.62, 'dive', { dir: -ts, h: 0.6 })
  b.pose(gk, 6.5, 'lie')
  b.pose(gk, 7.8, 'kneel')
  b.follower('away', 6, 60, 30, { k: 0.75, refX: 60 })
  b.follower('away', 8, 58, 45, { k: 0.7, refX: 60 })
  b.follower('home', 6, 40, 40, { k: 0.6, refX: 60 })
  b.follower('ref', 0, 55, 28, { k: 0.8, refX: 60 })

  b.feet(a7, 0, 3.0)
  b.ev(3, 'pass')
  b.fly(3, 3.8, b.at(a11, 3.8, 0.4), { roll: true })
  b.feet(a11, 3.8, 5.0)
  b.ev(5, 'pass')
  b.fly(5, 5.62, b.at(a9, 5.62, 0.3), { roll: true })
  b.pose(a9, 5.5, 'kick')
  b.ev(5.62, 'shot', { power: 1 })
  b.fly(5.62, 5.98, { x: 105.2, y: target, z: 0.35 }, { peak: 0.25 })
  b.ev(5.98, 'goal', { team: 'home' })
  b.fly(5.98, 6.5, { x: 106.5, y: target, z: 0 })
  b.pose(a9, 6.1, 'celebrate')
  b.pose(a7, 6.3, 'celebrate')
  b.pose(a11, 6.3, 'celebrate')

  return {
    mainEnd: 8.8,
    replay: { from: 4.6, to: 6.4, speed: 0.5 },
    climax: 5.98,
    outcome: 'goal',
    clock: 90 * 60 + r.int(60, 230),
    zoom: 1.12
  }
}

function rate(b) {
  const r = b.r
  const a6 = b.add('home', 6, [
    [0, 66, 28],
    [0.85, 69.5, 29.5],
    [3, 74, 31],
    [8.4, 80, 33]
  ])
  const a9 = b.add('home', r.pick([9, 19, 99]), [
    [0, 81, 41],
    [1.2, 86.5, 38.5],
    [2.05, b.J(91.5, 0.4), 36.5],
    [2.7, 94.6, 34.2],
    [3.4, 97, 31.5],
    [4.3, 99.2, 31.8],
    [4.5, 99.6, 32],
    [5.2, 100.8, 32.4],
    [8.4, 100.5, 33]
  ])
  const gk = b.add(
    'away',
    1,
    [
      [0, 103.5, 34],
      [1.3, 101, 35],
      [2.1, 97, 35.5],
      [2.45, 95.8, 35.6],
      [3.1, 95.4, 36.6],
      [8.4, 95.8, 36.4]
    ],
    { keeper: true }
  )
  b.pose(gk, 0, 'crouch')
  b.pose(gk, 2.5, 'dive', { dir: 1, h: 0.4 })
  b.pose(gk, 3.4, 'lie')
  b.pose(gk, 5.6, 'kneel')
  b.add('away', 3, [
    [0, 78, 46],
    [2, 85, 43],
    [4, 92, 39],
    [5, 95, 37.5],
    [8.4, 97, 36]
  ])
  b.follower('away', 5, 88, 26, { k: 0.4 })
  b.follower('away', 2, 84, 52, { k: 0.4 })
  b.follower('home', 10, 72, 46, { k: 0.5 })
  b.referee(70, 26)

  b.feet(a6, 0, 0.85)
  b.ev(0.85, 'pass')
  b.fly(0.85, 2.05, b.at(a9, 2.05, 0.5), { roll: true })
  b.feet(a9, 2.05, 4.45)
  b.pose(a9, 4.3, 'kick')
  b.ev(4.45, 'shot', { power: 0.55 })
  b.fly(4.45, 4.85, { x: 104.95, y: 30.45, z: 0.6 }, { peak: 0.2 })
  b.ev(4.85, 'post')
  b.fly(4.85, 5.9, { x: b.J(102.5, 1), y: b.J(21, 2), z: 0 }, { peak: 0.9 })
  b.fly(5.9, 7.6, { x: 107, y: b.J(15, 1.5), z: 0 }, { roll: true })
  b.ev(6.2, 'miss', { sound: false })
  b.pose(a9, 5.0, 'hands_head')
  b.pose(a9, 6.8, 'kneel')

  return {
    mainEnd: 8.4,
    replay: { from: 3.0, to: 5.3, speed: 0.55 },
    climax: 4.85,
    outcome: 'miss',
    clock: 88 * 60 + r.int(0, 59),
    zoom: 1.35
  }
}

function panenka(b) {
  const r = b.r
  const saved = r.bool(0.7)
  const sh = b.add('home', r.pick([10, 7, 21]), [
    [0, b.J(89.2, 0.3), b.J(30.5, 0.5)],
    [1.9, 89.3, 30.7],
    [2.6, 91.5, 32.4],
    [3.1, 93.2, 33.5],
    [3.25, 93.6, 33.8],
    [4, 94.5, 34.2],
    [5, 94, 33],
    [8, 92, 30]
  ])
  b.pose(sh, 0, 'stand')
  b.pose(sh, 1.9, 'auto')
  b.pose(sh, 3.1, 'kick')
  b.pose(sh, 4.9, 'hands_head')
  b.pose(sh, 6.6, 'kneel')
  const gk = b.add(
    'away',
    1,
    saved
      ? [
          [0, 105, 34],
          [3.25, 105, 34],
          [3.6, 104.6, 34],
          [4.55, 103.4, 34],
          [6, 102, 34.6],
          [8, 99, 36]
        ]
      : [
          [0, 105, 34],
          [3.25, 105, 34],
          [3.6, 104.7, 34],
          [8, 104.5, 34.2]
        ],
    { keeper: true }
  )
  b.pose(gk, 0, 'crouch')
  if (saved) {
    b.pose(gk, 4.35, 'catch')
    b.pose(gk, 5.4, 'celebrate')
  } else {
    b.pose(gk, 4.0, 'stand')
    b.pose(gk, 5.0, 'celebrate')
  }
  b.add('ref', 0, [[0, 90.5, 40.5]], { face: 1 })
  b.statics('home', [
    [4, 82.5, 22],
    [8, 83, 28],
    [9, 82.6, 40],
    [11, 83.2, 46]
  ])
  b.statics('away', [
    [5, 82.8, 25],
    [6, 83, 31],
    [3, 83.2, 37],
    [2, 82.7, 43]
  ])

  b.fly(0, 3.25, { x: 94, y: 34, z: 0 }, { from: { x: 94, y: 34, z: 0 } })
  b.ev(0.4, 'crowdwhistle', { dur: 2.2 })
  b.ev(1.5, 'whistle', { pattern: 'short' })
  b.ev(3.25, 'shot', { power: 0.45 })
  if (saved) {
    b.fly(3.25, 4.55, { x: 103.3, y: 34, z: 1.75 }, { peak: 2.2 })
    b.hold(gk, 4.55, 5.4, 1.25)
    b.hold(gk, 5.4, 9, 2.15, 0)
    b.ev(4.55, 'save')
    b.ev(4.9, 'cheer', { power: 0.65 })
  } else {
    b.fly(3.25, 4.5, { x: 108, y: b.J(34, 1), z: 3.4 }, { peak: 2.4 })
    b.fly(4.5, 6, { x: 111, y: 34, z: 0 }, { peak: 0.6 })
    b.ev(4.1, 'miss')
  }

  return {
    mainEnd: 8.0,
    replay: { from: 2.6, to: 4.9, speed: 0.55 },
    climax: saved ? 4.55 : 4.1,
    outcome: saved ? 'save' : 'miss',
    clock: 120 * 60,
    clockFixed: true,
    score0: [2, 2],
    zoom: 1.6,
    fixedX: 97,
    tagline: 'final',
    tension: (t) => {
      if (t < 2.8) return 0.55 + 0.08 * Math.sin(t * 3)
      if (t < 3.3) return 0.12
      if (t < (saved ? 4.55 : 4.1)) return 0.5
      return 0.95
    }
  }
}

function tacle(b) {
  const r = b.r
  const a11 = b.add('home', 11, [
    [0, 54, b.J(57, 1)],
    [1, 59, 56.5],
    [2, 65, 56],
    [3.2, b.J(73.5, 0.3), 55.5],
    [3.45, 74.8, 55.4],
    [3.9, 76.2, 55.8],
    [8.4, 76.4, 55.9]
  ])
  b.pose(a11, 3.3, 'fall')
  b.pose(a11, 4.0, 'lie')
  const d5 = b.add('away', r.pick([5, 4, 15]), [
    [0, 51, 52],
    [1, 57, 53.5],
    [2, 63.5, 54.6],
    [2.85, b.J(70.8, 0.3), 55.2],
    [3.3, 74.3, 55.3],
    [3.6, 75, 55.3],
    [5, 74.6, 55],
    [6.5, 73.5, 53],
    [8.4, 72, 51]
  ])
  b.pose(d5, 2.85, 'slide')
  b.pose(d5, 3.7, 'lie')
  b.pose(d5, 4.7, 'stand')
  b.pose(d5, 5.5, 'protest')
  const ref = b.add(
    'ref',
    0,
    [
      [0, 60, 42],
      [3.4, 64, 45],
      [4.5, 69, 50],
      [5.3, 72.2, 52.4],
      [8.4, 72.4, 52.5]
    ],
    { face: 1 }
  )
  b.pose(ref, 5.6, 'card')
  const a7 = b.add('home', 7, [
    [0, 60, 45],
    [3.6, 66, 48],
    [5.5, 73.5, 54],
    [8.4, 74, 54]
  ])
  b.pose(a7, 5.6, 'protest')
  const d6 = b.add('away', 6, [
    [0, 66, 40],
    [4, 70, 46],
    [5.8, 73, 52.8],
    [8.4, 73.2, 52.6]
  ])
  b.pose(d6, 6.0, 'protest')
  b.follower('home', 9, 80, 36, { k: 0.3 })
  b.follower('away', 3, 86, 44, { k: 0.3 })
  b.follower('away', 2, 84, 30, { k: 0.3 })

  b.feet(a11, 0, 3.3)
  b.fly(3.3, 4.6, { x: b.J(81, 1), y: b.J(61, 1), z: 0 }, { roll: true, peak: 0.3 })
  b.fly(4.6, 6, { x: 84, y: 62.5, z: 0 }, { roll: true })
  b.ev(3.25, 'tackle')
  b.ev(3.5, 'whistle', { pattern: 'long' })
  b.ev(5.75, 'card', { color: 'red' })

  return {
    mainEnd: 8.4,
    replay: { from: 2.2, to: 3.9, speed: 0.45 },
    climax: 3.25,
    outcome: 'card',
    clock: 67 * 60 + r.int(0, 59),
    zoom: 1.45
  }
}

function parade(b) {
  const r = b.r
  const target = r.pick([31.4, 36.5])
  const ts = Math.sign(target - 34)
  const a7 = b.add('home', 7, [
    [0, 84, b.J(61, 1)],
    [1.6, b.J(93.5, 0.5), 61.5],
    [2.4, 95, 60],
    [7.6, 94, 55]
  ])
  b.pose(a7, 1.45, 'kick')
  const a9 = b.add('home', 9, [
    [0, 88, 40],
    [1.6, 93, 38],
    [2.35, 98.6, 34.2],
    [2.6, 99.2, 33.6],
    [3.2, 99.8, 33.4],
    [7.6, 100.2, 34]
  ])
  b.pose(a9, 2.3, 'header')
  b.pose(a9, 3.6, 'hands_head')
  const d5 = b.add('away', 5, [
    [0, 90, 37],
    [1.6, 94, 36],
    [2.6, 98.2, 35],
    [7.6, 99, 35]
  ])
  b.pose(d5, 2.35, 'header')
  const gk = b.add(
    'away',
    1,
    [
      [0, 103.5, 40],
      [1.6, 103.5, 38.5],
      [2.5, 104, 35],
      [2.7, 104, 34.5],
      [2.95, 104.1, 34 + ts * 2.3],
      [7.6, 104.2, 34 + ts * 2.5]
    ],
    { keeper: true }
  )
  b.pose(gk, 0, 'crouch')
  b.pose(gk, 2.66, 'dive', { dir: ts, h: 1.1 })
  b.pose(gk, 3.6, 'lie')
  b.pose(gk, 4.8, 'stand')
  b.pose(gk, 5.3, 'celebrate')
  b.follower('away', 2, 96, 44, { k: 0.2 })
  b.follower('away', 4, 95, 29, { k: 0.2 })
  b.follower('home', 10, 86, 30, { k: 0.3 })
  b.follower('home', 8, 80, 44, { k: 0.3 })
  b.referee(80, 30)

  const H = { x: 99.3, y: 33.6, z: 2.15 }
  b.feet(a7, 0, 1.6)
  b.ev(1.6, 'cross')
  b.fly(1.6, 2.6, H, { peak: 5.5, curve: r.range(-2, 2) })
  b.ev(2.6, 'header')
  b.fly(2.6, 2.86, { x: 104.0, y: target * 0.9 + 3.4, z: b.J(1.4, 0.3) }, { peak: 0.1 })
  b.ev(2.86, 'save')
  b.fly(2.86, 3.8, { x: b.J(108, 0.5), y: 34 + ts * 7, z: 0 }, { peak: 3.2 })
  b.fly(3.8, 5, { x: 110, y: 34 + ts * 9, z: 0 }, { roll: true })
  b.ev(4.2, 'whistle', { pattern: 'short' })

  return {
    mainEnd: 7.6,
    replay: { from: 1.4, to: 3.4, speed: 0.45 },
    climax: 2.86,
    outcome: 'save',
    clock: 76 * 60 + r.int(0, 59),
    zoom: 1.35
  }
}

function absurde(b) {
  const r = b.r
  const d3 = b.add('away', 3, [
    [0, 92, 44],
    [0.7, 93, 43.5],
    [2, 94, 42],
    [8.4, 96, 40]
  ])
  const gk = b.add(
    'away',
    1,
    [
      [0, 102.5, 37.5],
      [1.9, 101.5, 38.2],
      [2.55, 101.2, 38.4],
      [3.2, 101.6, 37.5],
      [3.9, 103.2, 35],
      [4.6, 104, 34.5],
      [8.4, 104, 34.4]
    ],
    { keeper: true }
  )
  b.pose(gk, 2.45, 'kick')
  b.pose(gk, 3.95, 'dive', { dir: -1, h: 0.5 })
  b.pose(gk, 4.8, 'lie')
  b.pose(gk, 6.2, 'kneel')
  const d4 = b.add(
    'away',
    r.pick([4, 5, 24]),
    [
      [0, 97, 34],
      [2, 98.6, 37],
      [2.6, 98.8, 37.3],
      [4, 99, 37],
      [8.4, 98.5, 36]
    ],
    { face: -1 }
  )
  b.pose(d4, 4.7, 'hands_head')
  b.pose(d4, 6.5, 'kneel')
  const a9 = b.add('home', 9, [
    [0, 88, 40],
    [2, 95, 39.5],
    [2.6, 96.6, 39],
    [4.7, 98.4, 38.4],
    [8.4, 91, 31]
  ])
  b.pose(a9, 4.8, 'celebrate')
  b.follower('home', 10, 86, 28, { k: 0.2 })
  b.follower('away', 2, 90, 52, { k: 0.2 })
  b.follower('home', 7, 82, 48, { k: 0.3 })
  b.referee(82, 36)

  const goalY = b.J(34, 1.5)
  b.feet(d3, 0, 0.7)
  b.ev(0.7, 'pass')
  b.fly(0.7, 1.9, b.at(gk, 1.9, 0.5), { roll: true })
  b.feet(gk, 1.9, 2.55)
  b.ev(2.55, 'shot', { power: 1 })
  b.fly(2.55, 2.68, { x: 98.95, y: 37.3, z: 1.3 })
  b.ev(2.68, 'bonk')
  b.fly(2.68, 4.6, { x: 105.4, y: goalY, z: 0 }, { peak: 1.7 })
  b.ev(4.5, 'goal', { team: 'home', owngoal: true })
  b.fly(4.6, 5.0, { x: 106.5, y: goalY, z: 0 })

  return {
    mainEnd: 8.4,
    replay: { from: 2.2, to: 4.8, speed: 0.6 },
    climax: 4.5,
    outcome: 'goal',
    clock: 34 * 60 + r.int(0, 59),
    zoom: 1.45
  }
}

const BUILDERS = { lucarne, contre, rate, panenka, tacle, parade, absurde }

export function buildScenario(id, seed) {
  const fn = BUILDERS[id] ?? lucarne
  const b = new Builder(seed)
  const meta = fn(b)
  return b.finalize({ ...meta, id: BUILDERS[id] ? id : 'lucarne', seed })
}
