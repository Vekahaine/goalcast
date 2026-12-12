import { PITCH, mapTime } from './scenarios.js'
import { hashString, makeRng } from '../lib/rng.js'

/**
 * Moteur de rendu "vue broadcast TV" en Canvas 2D.
 * Projection perspective depuis une caméra placée en tribune (côté y=68), qui suit le ballon.
 * Tout l'habillage TV (logo, REC, bandeau, REPLAY) est dessiné DANS le canvas pour que la vidéo
 * exportée (canvas.captureStream) le contienne.
 */

export const W = 1280
export const H = 720
const F = 1580
const CAMY = 128
const CAMH = 40
const FONT = '"Barlow Condensed", "Arial Narrow", "Roboto Condensed", sans-serif'

const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
const clamp01 = (v) => clamp(v, 0, 1)
const easeOut = (t) => 1 - Math.pow(1 - clamp01(t), 3)
const smooth = (v) => {
  const x = clamp01(v)
  return x * x * (3 - 2 * x)
}
const easeOutBack = (t) => {
  const c1 = 1.70158
  const c3 = c1 + 1
  const x = clamp01(t)
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2)
}

function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16)
  const r = Math.round(((n >> 16) & 255) * f)
  const g = Math.round(((n >> 8) & 255) * f)
  const b = Math.round((n & 255) * f)
  return `rgb(${clamp(r, 0, 255)},${clamp(g, 0, 255)},${clamp(b, 0, 255)})`
}

const DEFAULT_STRINGS = {
  live: 'EN DIRECT',
  commentary: 'COMMENTAIRE',
  venue: 'STADE DE LA CABINE',
  replay: 'REPLAY',
  rec: 'REC',
  goal: 'BUUUT !',
  owngoal: 'CONTRE SON CAMP !',
  post: 'POTEAU !',
  save: 'QUELLE PARADE !',
  red: 'CARTON ROUGE',
  miss: 'INCROYABLE RATÉ !',
  final: 'FINALE · TIRS AU BUT',
  imported: 'EXTRAIT IMPORTÉ'
}

const BOARD_TEXTS = ['GOALCAST', 'LA CABINE', "MICRO D'OR", 'VAR·TV', 'BUUUT !', 'ALLEZ !', 'REPLAY', 'CRIEZ !']
const BOARD_COLORS = [
  ['#0B0F19', '#00E676'],
  ['#00E676', '#0B0F19'],
  ['#FFD700', '#0B0F19'],
  ['#141B2D', '#FFD700'],
  ['#C62828', '#FFFFFF'],
  ['#0D47A1', '#FFFFFF']
]

function buildCrowdTexture(kits, seed) {
  const r = makeRng(seed)
  const c = document.createElement('canvas')
  c.width = 1600
  c.height = 420
  const g = c.getContext('2d')
  const grd = g.createLinearGradient(0, 0, 0, c.height)
  grd.addColorStop(0, '#05070d')
  grd.addColorStop(0.15, '#0f1626')
  grd.addColorStop(1, '#1c2538')
  g.fillStyle = grd
  g.fillRect(0, 0, c.width, c.height)
  // toit + projecteurs
  g.fillStyle = '#04060b'
  g.fillRect(0, 0, c.width, 34)
  for (let x = 40; x < c.width; x += 160) {
    const lg = g.createRadialGradient(x, 18, 1, x, 18, 40)
    lg.addColorStop(0, 'rgba(255,255,240,0.95)')
    lg.addColorStop(0.3, 'rgba(255,255,220,0.35)')
    lg.addColorStop(1, 'rgba(255,255,220,0)')
    g.fillStyle = lg
    g.fillRect(x - 40, 0, 80, 60)
  }
  const palette = [kits.home.shirt, kits.home.shirt, kits.away.shirt, '#1b2333', '#2a3347', '#3b4257', '#8d6e63', '#e0e0e0', kits.home.trim]
  const skins = ['#f1c27d', '#c68642', '#8d5524', '#ffdbac', '#e0ac69']
  for (let row = 0; row < 24; row++) {
    const y = 46 + row * 15.5
    if (row % 8 === 7) {
      g.fillStyle = 'rgba(0,0,0,0.45)'
      g.fillRect(0, y - 4, c.width, 6)
      continue
    }
    for (let x = 2; x < c.width; x += 8 + r.range(0, 3)) {
      if (r.next() < 0.06) continue
      const col = palette[Math.floor(r.next() * palette.length)]
      g.fillStyle = shade(col, 0.55 + row * 0.018)
      g.fillRect(x, y, 6, 9)
      g.fillStyle = shade(skins[Math.floor(r.next() * skins.length)], 0.6 + row * 0.015)
      g.beginPath()
      g.arc(x + 3, y - 2, 2.6, 0, Math.PI * 2)
      g.fill()
    }
  }
  // quelques banderoles / tifos
  for (let i = 0; i < 5; i++) {
    const x = r.range(0, c.width - 220)
    const y = r.range(120, 330)
    g.fillStyle = r.bool() ? kits.home.shirt : kits.away.shirt
    g.globalAlpha = 0.55
    g.fillRect(x, y, r.range(120, 220), 22)
    g.globalAlpha = 1
  }
  // adoucissement : la foule doit rester un décor, pas un bruit visuel
  const out = document.createElement('canvas')
  out.width = c.width
  out.height = c.height
  const og = out.getContext('2d')
  og.filter = 'blur(1.2px) saturate(0.8)'
  og.drawImage(c, 0, 0)
  og.filter = 'none'
  og.fillStyle = 'rgba(8,12,22,0.28)'
  og.fillRect(0, 0, out.width, out.height)
  return out
}

/** Paramètres d'articulation d'une silhouette selon sa pose. */
function figureFor(ps, speed, phase) {
  const f = { z: 0, rot: 0, pivot: 0, hipY: -0.93, l1: 0, l2: 0, k1: 0.1, k2: 0.1, a1: 0.15, a2: -0.15, e1: 0.3, e2: 0.3, lean: 0, card: false, shadowW: 0.42 }
  const run = () => {
    const amp = clamp(speed / 7, 0, 1)
    const sn = Math.sin(phase)
    f.l1 = sn * 0.75 * amp
    f.l2 = -sn * 0.75 * amp
    f.k1 = 0.15 + Math.max(0, -Math.cos(phase)) * 1.1 * amp
    f.k2 = 0.15 + Math.max(0, Math.cos(phase)) * 1.1 * amp
    f.a1 = -sn * 0.7 * amp
    f.a2 = sn * 0.7 * amp
    f.e1 = f.e2 = 0.4 + 0.9 * amp
    f.lean = 0.18 * amp
    f.z = Math.abs(Math.sin(phase)) * 0.05 * amp
  }
  const stand = () => {
    f.l1 = 0.06
    f.l2 = -0.06
    f.a1 = 0.12
    f.a2 = -0.12
    f.e1 = f.e2 = 0.25
  }
  const auto = () => (speed > 0.5 ? run() : stand())
  const t = ps.since
  switch (ps.name) {
    case 'stand':
      stand()
      break
    case 'crouch':
      if (speed > 0.8) {
        run()
        f.hipY = -0.86
      } else {
        stand()
        f.hipY = -0.78
        f.l1 = 0.35
        f.l2 = -0.3
        f.k1 = 0.7
        f.k2 = 0.7
      }
      f.lean = 0.28
      f.a1 = 0.9
      f.a2 = 0.6
      f.e1 = f.e2 = 0.5
      break
    case 'kick':
      if (t < 0.45) {
        const q = clamp01(t / 0.28)
        f.l1 = -0.7 + 2.0 * easeOut(q)
        f.k1 = 0.9 * (1 - q) + 0.1
        f.l2 = -0.15
        f.k2 = 0.2
        f.a1 = -0.9
        f.a2 = 1.1
        f.e1 = f.e2 = 0.3
        f.lean = -0.12
      } else auto()
      break
    case 'slide':
      f.rot = -1.2
      f.l1 = 1.35
      f.k1 = 0
      f.l2 = 0.9
      f.k2 = 0.8
      f.a1 = -2.2
      f.a2 = 0.6
      f.e1 = f.e2 = 0.2
      f.shadowW = 0.9
      break
    case 'fall': {
      const q = easeOut(t / 0.5)
      f.rot = 1.5 * q
      f.z = Math.sin(Math.PI * clamp01(t / 0.5)) * 0.25
      f.l1 = -0.4 * q
      f.l2 = -1.0 * q
      f.k1 = 0.6
      f.k2 = 0.3
      f.a1 = 1.6 * q
      f.a2 = 2.2 * q
      f.e1 = f.e2 = 0.3
      f.shadowW = 0.9
      break
    }
    case 'lie':
      f.rot = 1.5
      f.l1 = -0.3 + Math.sin(t * 3) * 0.15
      f.l2 = -0.9
      f.k1 = 0.9 + Math.sin(t * 3) * 0.3
      f.k2 = 0.4
      f.a1 = 2.6
      f.a2 = 2.0
      f.e1 = 0.8
      f.e2 = 1.2
      f.shadowW = 1
      break
    case 'dive': {
      const dir = (ps.o.dir ?? 1) >= 0 ? 1 : -1
      const q = clamp01(t / 0.85)
      f.rot = dir * 1.35 * easeOut(t / 0.3)
      f.pivot = -0.5
      f.z = q < 1 ? (ps.o.h ?? 1) * Math.sin(Math.PI * q) + 0.2 * q : 0.2
      f.a1 = 3.0
      f.a2 = 3.25
      f.e1 = f.e2 = 0
      f.l1 = 0.15
      f.l2 = -0.15
      f.k1 = f.k2 = 0
      f.shadowW = 1.1
      break
    }
    case 'celebrate':
      auto()
      f.a1 = Math.PI - 0.4 + Math.sin(t * 9) * 0.25
      f.a2 = -(Math.PI - 0.4) - Math.sin(t * 9) * 0.25
      f.e1 = f.e2 = 0.1
      if (speed <= 0.5) f.z = Math.abs(Math.sin(t * 6)) * 0.35
      break
    case 'hands_head':
      auto()
      f.a1 = 2.4
      f.e1 = 1.2
      f.a2 = -2.4
      f.e2 = -1.2
      f.lean = -0.08
      break
    case 'kneel':
      f.hipY = -0.5
      f.l1 = 1.45
      f.k1 = 1.5
      f.l2 = 0.2
      f.k2 = 1.7
      f.lean = 0.35
      f.a1 = 0.6
      f.a2 = 0.3
      f.e1 = f.e2 = 0.5
      break
    case 'card':
      stand()
      f.a1 = Math.PI
      f.e1 = 0
      f.a2 = -0.1
      f.card = true
      break
    case 'header': {
      const q = clamp01(t / 0.65)
      if (q >= 1) {
        auto()
        break
      }
      f.z = 0.6 * Math.sin(Math.PI * q)
      f.l1 = -0.2
      f.l2 = 0.3
      f.k1 = f.k2 = 1.0
      f.a1 = 1.7
      f.a2 = -1.7
      f.e1 = f.e2 = 0.2
      f.lean = q < 0.5 ? -0.25 : 0.35
      break
    }
    case 'protest':
      auto()
      f.a1 = 1.5 + Math.sin(t * 5) * 0.25
      f.a2 = -1.5 - Math.sin(t * 5) * 0.25
      f.e1 = -0.6
      f.e2 = 0.6
      break
    case 'catch':
      stand()
      f.hipY = -0.88
      f.a1 = 1.3
      f.a2 = 1.1
      f.e1 = 0.6
      f.e2 = 0.7
      f.lean = 0.1
      break
    default:
      auto()
  }
  return f
}

function limb(g, x0, y0, ang1, L1, ang2, L2, c1, c2, w) {
  const x1 = x0 + Math.sin(ang1) * L1
  const y1 = y0 + Math.cos(ang1) * L1
  const x2 = x1 + Math.sin(ang2) * L2
  const y2 = y1 + Math.cos(ang2) * L2
  g.lineWidth = w
  g.strokeStyle = c1
  g.beginPath()
  g.moveTo(x0, y0)
  g.lineTo(x1, y1)
  g.stroke()
  g.strokeStyle = c2
  g.beginPath()
  g.moveTo(x1, y1)
  g.lineTo(x2, y2)
  g.stroke()
  return [x2, y2]
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath()
  g.moveTo(x + r, y)
  g.lineTo(x + w - r, y)
  g.quadraticCurveTo(x + w, y, x + w, y + r)
  g.lineTo(x + w, y + h - r)
  g.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
  g.lineTo(x + r, y + h)
  g.quadraticCurveTo(x, y + h, x, y + h - r)
  g.lineTo(x, y + r)
  g.quadraticCurveTo(x, y, x + r, y)
  g.closePath()
}

/** Dessine une silhouette en coordonnées locales (mètres, pieds à l'origine, y vers le bas). */
function drawFigure(g, f, pl, face, s) {
  const kit = pl.kit
  const hip = f.hipY
  const sh = hip - 0.56
  g.lineCap = 'round'
  g.lineJoin = 'round'
  // jambe arrière
  const foot2 = limb(g, -0.04, hip, f.l2, 0.47, f.l2 - f.k2, 0.46, shade(pl.skin, 0.75), shade(kit.socks, 0.7), 0.15)
  g.fillStyle = '#0a0a0a'
  g.beginPath()
  g.arc(foot2[0], foot2[1], 0.075, 0, Math.PI * 2)
  g.fill()
  // jambe avant
  const foot1 = limb(g, 0.04, hip, f.l1, 0.47, f.l1 - f.k1, 0.46, pl.skin, kit.socks, 0.16)
  g.fillStyle = '#111'
  g.beginPath()
  g.ellipse(foot1[0] + 0.04, foot1[1], 0.1, 0.065, 0, 0, Math.PI * 2)
  g.fill()
  // short
  g.fillStyle = kit.shorts
  roundRect(g, -0.21, hip - 0.1, 0.42, 0.26, 0.05)
  g.fill()

  g.save()
  g.translate(0, hip)
  g.rotate(f.lean)
  g.translate(0, -hip)
  // bras arrière
  const hand2 = limb(g, -0.02, sh + 0.06, f.a2, 0.3, f.a2 + f.e2, 0.28, shade(kit.shirt, 0.7), shade(pl.skin, 0.75), 0.11)
  if (pl.keeper) {
    g.fillStyle = shade(kit.gloves ?? '#fff', 0.8)
    g.beginPath()
    g.arc(hand2[0], hand2[1], 0.08, 0, Math.PI * 2)
    g.fill()
  }
  // torse
  g.fillStyle = kit.shirt
  roundRect(g, -0.22, sh - 0.03, 0.44, hip - sh + 0.02, 0.09)
  g.fill()
  g.fillStyle = kit.trim
  g.fillRect(0.11, sh + 0.02, 0.045, hip - sh - 0.08)
  g.fillRect(-0.16, sh - 0.03, 0.32, 0.045)
  // numéro
  if (s > 9 && pl.num) {
    g.save()
    g.translate(-0.02, sh + 0.25)
    g.scale(face / s, 1 / s)
    g.fillStyle = kit.trim
    g.font = `800 ${Math.round(0.24 * s)}px ${FONT}`
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText(String(pl.num), 0, 0)
    g.restore()
  }
  // tête
  g.fillStyle = pl.skin
  g.beginPath()
  g.arc(0.02, sh - 0.2, 0.135, 0, Math.PI * 2)
  g.fill()
  if (!pl.bald) {
    g.fillStyle = pl.hair
    g.beginPath()
    g.arc(0.0, sh - 0.23, 0.14, Math.PI * 1.02, Math.PI * 2.05)
    g.fill()
  }
  // bras avant
  const hand1 = limb(g, 0.03, sh + 0.06, f.a1, 0.3, f.a1 + f.e1, 0.28, kit.shirt, pl.skin, 0.12)
  if (pl.keeper) {
    g.fillStyle = kit.gloves ?? '#fff'
    g.beginPath()
    g.arc(hand1[0], hand1[1], 0.085, 0, Math.PI * 2)
    g.fill()
  }
  if (f.card) {
    g.fillStyle = '#FF1744'
    g.strokeStyle = '#fff'
    g.lineWidth = 0.025
    g.fillRect(hand1[0] - 0.13, hand1[1] - 0.42, 0.26, 0.36)
    g.strokeRect(hand1[0] - 0.13, hand1[1] - 0.42, 0.26, 0.36)
  }
  g.restore()
}

export class BroadcastEngine {
  constructor(canvas) {
    this.canvas = canvas
    canvas.width = W
    canvas.height = H
    this.g = canvas.getContext('2d', { alpha: false })
    this.sc = null
    this.video = null
    this.commentator = '—'
    this.recording = false
    this.strings = { ...DEFAULT_STRINGS }
    this.view = { camX: 80, zoom: 1.25, fy: 0, shx: 0, shy: 0 }
    this.dist = new Map()
    this.crowdTex = null
  }

  async ready() {
    try {
      await Promise.race([
        Promise.all([document.fonts.load(`800 40px "Barlow Condensed"`), document.fonts.load(`italic 900 40px "Barlow Condensed"`)]),
        new Promise((r) => setTimeout(r, 1500))
      ])
    } catch {
      /* police de repli */
    }
  }

  setStrings(s) {
    this.strings = { ...DEFAULT_STRINGS, ...(s ?? {}) }
  }

  setCommentator(name) {
    this.commentator = (name || '—').toUpperCase()
  }

  setRecording(on) {
    this.recording = on
  }

  setScenario(sc) {
    this.sc = sc
    this.video = null
    this.crowdTex = buildCrowdTexture(sc.kits, sc.seed ^ 0x5a5a)
    this.dist = new Map()
    const end = sc.mainEnd + 1
    const dt = 1 / 30
    for (const pl of sc.players) {
      const arr = new Float32Array(Math.ceil(end / dt) + 2)
      let prev = pl.pos(0)
      let acc = 0
      for (let i = 1; i < arr.length; i++) {
        const p = pl.pos(i * dt)
        acc += Math.hypot(p.x - prev.x, p.y - prev.y)
        arr[i] = acc
        prev = p
      }
      this.dist.set(pl.id, arr)
    }
    const barr = new Float32Array(Math.ceil(end / dt) + 2)
    let bp = sc.ball(0)
    let bacc = 0
    for (let i = 1; i < barr.length; i++) {
      const p = sc.ball(i * dt)
      bacc += Math.hypot(p.x - bp.x, p.y - bp.y, p.z - bp.z)
      barr[i] = bacc
      bp = p
    }
    this.dist.set('ball', barr)
  }

  setVideo(video, clip) {
    this.video = video
    this.sc = null
    const r = makeRng(hashString(clip.url ?? clip.name ?? 'video'))
    const names = ['NFC', 'AST', 'OCO', 'ROR', 'SLU', 'DCR', 'RPE', 'IBA']
    const h = r.int(0, names.length - 1)
    const a = (h + r.int(1, names.length - 1)) % names.length
    this.videoInfo = {
      home: names[h],
      away: names[a],
      score: [r.int(0, 3), r.int(0, 3)],
      clockStart: (r.int(55, 88) * 60 + r.int(0, 59))
    }
  }

  distAt(id, a) {
    const arr = this.dist.get(id)
    if (!arr) return 0
    const f = clamp(a * 30, 0, arr.length - 1)
    const i = Math.floor(f)
    const j = Math.min(arr.length - 1, i + 1)
    return arr[i] + (arr[j] - arr[i]) * (f - i)
  }

  /** Projection monde → écran : [x, y, pixels par mètre]. */
  P(x, y, z) {
    const d = Math.max(20, CAMY - y)
    const k = F / d
    const v = this.view
    return [W / 2 + v.zoom * (x - v.camX) * k + v.shx, H * 0.5 + v.zoom * ((CAMH - z) * k - v.fy) + v.shy, k * v.zoom]
  }

  camera(a, phase, T) {
    const sc = this.sc
    const replay = phase === 'replay' || phase === 'end'
    const offs = replay ? [-0.2, 0, 0.2, 0.35] : [-0.6, -0.3, 0, 0.3, 0.6, 0.9]
    let bx = 0
    let by = 0
    for (const o of offs) {
      const b = sc.ball(Math.max(0, a + o))
      bx += b.x
      by += b.y
    }
    bx /= offs.length
    by /= offs.length
    let zoom = sc.zoom * 1.3 * (replay ? 1.45 : 1)
    if (!replay) {
      for (const e of sc.events) if (e.type === 'goal' && a > e.t) zoom *= 1 + 0.12 * smooth((a - e.t) / 1.2)
      if (sc.fixedX != null) bx = sc.fixedX
    }
    const half = 38 / zoom
    const camX = clamp(bx, -3 + half, 108 - half)
    // on vise un peu "devant" l'action pour qu'elle ne passe pas sous le bandeau TV
    const fyW = clamp(34 + (by - 34) * (replay ? 0.95 : 0.75) + 3, 10, 64)
    let amp = 0
    const SH = { goal: 9, post: 6, tackle: 5, save: 3, bonk: 3 }
    for (const e of sc.events) {
      if (SH[e.type] && a >= e.t) amp += SH[e.type] * Math.exp(-(a - e.t) * 3.2)
    }
    this.view = {
      camX,
      zoom,
      fy: (CAMH * F) / (CAMY - fyW),
      shx: Math.sin(T * 61) * amp,
      shy: Math.cos(T * 53) * amp * 0.7
    }
  }

  // ───────────── Rendu principal ─────────────

  render(T, opts = {}) {
    const g = this.g
    if (this.video) return this.renderVideo(T, opts)
    if (!this.sc) {
      g.fillStyle = '#0B0F19'
      g.fillRect(0, 0, W, H)
      return
    }
    const sc = this.sc
    const m = mapTime(sc, T)
    const a = m.a
    this.camera(a, m.phase, T)
    const tension = sc.tension(Math.min(T, sc.mainEnd))

    g.fillStyle = '#05070d'
    g.fillRect(0, 0, W, H)
    this.drawStands(T, tension)
    this.drawBoards(T)
    this.drawPitch()
    this.drawGoalNet(105, 1, a)
    this.drawGoalNet(0, -1, a)

    const items = []
    for (const pl of sc.players) {
      const p = pl.pos(a)
      items.push({ y: p.y, draw: () => this.drawPlayer(pl, a) })
    }
    const ball = sc.ball(a)
    items.push({ y: ball.y + 0.01, draw: () => this.drawBall(ball, a) })
    for (const gx of [105, 0]) {
      items.push({ y: PITCH.GY1, draw: () => this.drawGoalFrame(gx, a, 'far') })
      items.push({ y: PITCH.GY2, draw: () => this.drawGoalFrame(gx, a, 'near') })
    }
    items.sort((p, q) => p.y - q.y)
    for (const it of items) it.draw()

    if (opts.hud === false) return
    this.drawPost(m)
    this.drawHud(T, m, opts)
  }

  drawStands(T, tension) {
    const g = this.g
    const tex = this.crowdTex
    const [, yb] = this.P(this.view.camX, -6, 0)
    if (yb <= 0 || !tex) return
    const bounce = Math.sin(T * 13) * tension * 2.2
    const scale = (yb + 10) / tex.height
    const tileW = tex.width * scale
    let off = -((this.view.camX * 9 * this.view.zoom) % tileW)
    if (off > 0) off -= tileW
    for (let x = off; x < W; x += tileW) g.drawImage(tex, x, bounce - 10, tileW + 1, yb + 10)
    // flashs d'appareils photo
    const n = Math.floor(tension * 10)
    g.fillStyle = 'rgba(255,255,255,0.9)'
    for (let i = 0; i < n; i++) {
      if (Math.random() < 0.5) continue
      g.fillRect(Math.random() * W, 30 + Math.random() * (yb - 40), 2, 2)
    }
  }

  drawBoards(T) {
    const g = this.g
    const shift = Math.floor(T / 4)
    for (let i = -3; i < 14; i++) {
      const x0 = i * 10
      const x1 = x0 + 10
      const [ax, ay] = this.P(x0, -1.2, 0.95)
      const [bx, by] = this.P(x1, -1.2, 0)
      if (bx < 0 || ax > W) continue
      const [bg, fg] = BOARD_COLORS[(i + 20 + shift) % BOARD_COLORS.length]
      g.fillStyle = bg
      g.fillRect(ax, ay, bx - ax + 1, by - ay)
      const h = by - ay
      g.fillStyle = fg
      g.font = `italic 900 ${Math.max(6, h * 0.72)}px ${FONT}`
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.fillText(BOARD_TEXTS[(i + 40 + shift) % BOARD_TEXTS.length], (ax + bx) / 2, ay + h * 0.55, bx - ax - 6)
    }
    const [, ty] = this.P(0, -1.2, 0)
    g.fillStyle = 'rgba(0,0,0,0.35)'
    g.fillRect(0, ty, W, 3)
  }

  quad(x0, y0, x1, y1) {
    const g = this.g
    const a = this.P(x0, y0, 0)
    const b = this.P(x1, y0, 0)
    const c = this.P(x1, y1, 0)
    const d = this.P(x0, y1, 0)
    g.beginPath()
    g.moveTo(a[0], a[1])
    g.lineTo(b[0], b[1])
    g.lineTo(c[0], c[1])
    g.lineTo(d[0], d[1])
    g.closePath()
    g.fill()
  }

  polyline(pts, close = false) {
    const g = this.g
    g.beginPath()
    pts.forEach(([x, y], i) => {
      const [sx, sy] = this.P(x, y, 0)
      if (i === 0) g.moveTo(sx, sy)
      else g.lineTo(sx, sy)
    })
    if (close) g.closePath()
    g.stroke()
  }

  arc(cx, cy, r, a0, a1, n = 40) {
    const pts = []
    for (let i = 0; i <= n; i++) {
      const a = a0 + ((a1 - a0) * i) / n
      pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r])
    }
    this.polyline(pts)
  }

  drawPitch() {
    const g = this.g
    g.fillStyle = '#1b6a30'
    this.quad(-40, -1.2, 145, 90)
    const sw = PITCH.L / 16
    for (let i = -6; i < 22; i++) {
      g.fillStyle = i % 2 === 0 ? '#217a38' : '#1c6e32'
      this.quad(i * sw, -1.2, (i + 1) * sw, 90)
    }
    // ombrage de profondeur
    const [, yTop] = this.P(this.view.camX, -1.2, 0)
    const shadeG = g.createLinearGradient(0, yTop, 0, H)
    shadeG.addColorStop(0, 'rgba(0,0,0,0.35)')
    shadeG.addColorStop(0.5, 'rgba(0,0,0,0.05)')
    shadeG.addColorStop(1, 'rgba(255,255,255,0.04)')
    g.fillStyle = shadeG
    g.fillRect(0, Math.max(0, yTop), W, H)

    const [, , sm] = this.P(this.view.camX, 34, 0)
    g.strokeStyle = 'rgba(255,255,255,0.82)'
    g.lineWidth = Math.max(1.2, 0.13 * sm)
    g.lineCap = 'butt'
    const L = PITCH.L
    const Wd = PITCH.W
    this.polyline([[0, 0], [L, 0], [L, Wd], [0, Wd]], true)
    this.polyline([[L / 2, 0], [L / 2, Wd]])
    this.arc(L / 2, 34, 9.15, 0, Math.PI * 2, 60)
    for (const [gx, dir] of [[0, 1], [L, -1]]) {
      this.polyline([[gx, 13.84], [gx + dir * 16.5, 13.84], [gx + dir * 16.5, 54.16], [gx, 54.16]])
      this.polyline([[gx, 24.84], [gx + dir * 5.5, 24.84], [gx + dir * 5.5, 43.16], [gx, 43.16]])
      const spot = gx + dir * 11
      const ang = Math.acos(5.5 / 9.15)
      if (dir === 1) this.arc(spot, 34, 9.15, -ang, ang, 24)
      else this.arc(spot, 34, 9.15, Math.PI - ang, Math.PI + ang, 24)
      const [sx, sy, ss] = this.P(spot, 34, 0)
      g.fillStyle = 'rgba(255,255,255,0.85)'
      g.beginPath()
      g.ellipse(sx, sy, Math.max(1.2, 0.11 * ss), Math.max(0.8, 0.05 * ss), 0, 0, Math.PI * 2)
      g.fill()
    }
    const [cx, cy, cs] = this.P(L / 2, 34, 0)
    g.beginPath()
    g.ellipse(cx, cy, Math.max(1.2, 0.11 * cs), Math.max(0.8, 0.05 * cs), 0, 0, Math.PI * 2)
    g.fill()
    for (const [x, y, a0] of [[0, 0, 0], [L, 0, Math.PI / 2], [L, Wd, Math.PI], [0, Wd, -Math.PI / 2]]) {
      this.arc(x, y, 1, a0, a0 + Math.PI / 2, 8)
    }
  }

  netShake(gx, a) {
    const sc = this.sc
    let best = null
    for (const e of sc.events) {
      if (e.type !== 'goal' || a < e.t || a - e.t > 3) continue
      const b = sc.ball(e.t)
      if ((gx > 50) !== (b.x > 50)) continue
      const dt = a - e.t
      best = { amp: 0.9 * Math.exp(-dt * 2.2) * Math.sin(dt * 22 + 0.4), iy: b.y, iz: Math.max(0.3, b.z) }
    }
    return best
  }

  drawGoalNet(gx, dir, a) {
    const g = this.g
    const y1 = PITCH.GY1
    const y2 = PITCH.GY2
    const h = PITCH.GH
    const depth = 2
    const backH = 1.9
    const sh = this.netShake(gx, a)
    const disp = (y, z) => (sh ? sh.amp * Math.exp(-((y - sh.iy) ** 2 + (z - sh.iz) ** 2) / 1.6) : 0)
    const bx = (y, z) => gx + dir * (depth + disp(y, z))
    const [px] = this.P(gx, 34, 0)
    if (px < -200 || px > W + 200) return
    // ombre du but
    g.fillStyle = 'rgba(0,0,0,0.18)'
    this.quad(Math.min(gx, gx + dir * depth), y1, Math.max(gx, gx + dir * depth), y2)
    g.strokeStyle = 'rgba(235,240,245,0.34)'
    g.lineWidth = 1
    const line3 = (pts) => {
      g.beginPath()
      pts.forEach(([x, y, z], i) => {
        const [sx, sy] = this.P(x, y, z)
        if (i === 0) g.moveTo(sx, sy)
        else g.lineTo(sx, sy)
      })
      g.stroke()
    }
    for (let y = y1; y <= y2 + 0.01; y += 0.45) {
      const pts = []
      for (let z = 0; z <= backH + 0.01; z += 0.38) pts.push([bx(y, z), y, z])
      pts.push([gx, y, h])
      line3(pts)
    }
    for (let z = 0; z <= backH + 0.01; z += 0.38) {
      const pts = []
      for (let y = y1; y <= y2 + 0.01; y += 0.6) pts.push([bx(y, z), y, z])
      line3(pts)
    }
    for (const yy of [y1, y2]) {
      for (let k = 0; k <= 1.001; k += 0.25) {
        line3([
          [gx + dir * depth * k, yy, 0],
          [gx + dir * depth * k, yy, h - (h - backH) * k]
        ])
      }
      for (let z = 0.4; z < h; z += 0.5) line3([[gx, yy, z], [gx + dir * depth, yy, Math.min(z, backH)]])
    }
  }

  drawGoalFrame(gx, a, part) {
    const g = this.g
    const h = PITCH.GH
    const [px] = this.P(gx, 34, 0)
    if (px < -200 || px > W + 200) return
    let wob = 0
    for (const e of this.sc.events) {
      if (e.type === 'post' && a >= e.t && a - e.t < 1.2 && gx > 50) wob = 0.06 * Math.exp(-(a - e.t) * 4) * Math.sin((a - e.t) * 60)
    }
    const yy = part === 'far' ? PITCH.GY1 : PITCH.GY2
    const [x0, y0, s] = this.P(gx + wob, yy, 0)
    const [x1, y1] = this.P(gx + wob, yy, h)
    g.strokeStyle = '#f4f6f8'
    g.lineCap = 'round'
    g.lineWidth = Math.max(2, 0.13 * s)
    g.beginPath()
    g.moveTo(x0, y0)
    g.lineTo(x1, y1)
    if (part === 'far') {
      const [x2, y2] = this.P(gx + wob, PITCH.GY2, h)
      g.lineTo(x2, y2)
    }
    g.stroke()
  }

  drawPlayer(pl, a) {
    const g = this.g
    const p = pl.pos(a)
    const v = pl.vel(a)
    const speed = Math.hypot(v.x, v.y)
    const ps = pl.pose(a)
    const [sx, sy, s] = this.P(p.x, p.y, 0)
    if (sx < -80 || sx > W + 80 || sy < -60 || sy > H + 160) return
    let face
    if (Math.abs(v.x) > 0.4) face = v.x > 0 ? 1 : -1
    else {
      const b = this.sc.ball(a)
      face = Math.abs(b.x - p.x) > 0.3 ? Math.sign(b.x - p.x) : pl.face
    }
    const fig = figureFor(ps, speed, this.distAt(pl.id, a) * 2.3)
    g.fillStyle = 'rgba(0,0,0,0.3)'
    g.beginPath()
    g.ellipse(sx, sy, fig.shadowW * s, 0.13 * s, 0, 0, Math.PI * 2)
    g.fill()
    g.save()
    g.translate(sx, sy - fig.z * s)
    g.scale(s * face, s)
    if (fig.rot) {
      g.translate(0, fig.pivot)
      g.rotate(fig.rot)
      g.translate(0, -fig.pivot)
    }
    drawFigure(g, fig, pl, face, s)
    g.restore()
  }

  drawBall(b, a) {
    const g = this.g
    const [sx, sy, s] = this.P(b.x, b.y, 0)
    const [bx, by] = this.P(b.x, b.y, b.z)
    if (bx < -40 || bx > W + 40) return
    const r = Math.max(2.6, 0.16 * s)
    g.fillStyle = `rgba(0,0,0,${0.35 / (1 + b.z * 0.35)})`
    g.beginPath()
    g.ellipse(sx, sy, (r * 1.1) / (1 + b.z * 0.15), (r * 0.45) / (1 + b.z * 0.15), 0, 0, Math.PI * 2)
    g.fill()
    const prev = this.sc.ball(Math.max(0, a - 0.05))
    const speed = Math.hypot(b.x - prev.x, b.y - prev.y, b.z - prev.z) / 0.05
    if (speed > 11) {
      const [px, py] = this.P(prev.x, prev.y, prev.z)
      const tg = g.createLinearGradient(px, py, bx, by)
      tg.addColorStop(0, 'rgba(255,255,255,0)')
      tg.addColorStop(1, 'rgba(255,255,255,0.45)')
      g.strokeStyle = tg
      g.lineWidth = r * 1.5
      g.lineCap = 'round'
      g.beginPath()
      g.moveTo(px, py)
      g.lineTo(bx, by)
      g.stroke()
    }
    const grd = g.createRadialGradient(bx - r * 0.35, by - r * 0.35, r * 0.1, bx, by, r)
    grd.addColorStop(0, '#ffffff')
    grd.addColorStop(1, '#b9c2cc')
    g.fillStyle = grd
    g.beginPath()
    g.arc(bx, by, r, 0, Math.PI * 2)
    g.fill()
    const rot = this.distAt('ball', a) / 0.11
    g.fillStyle = '#1b1f27'
    for (let i = 0; i < 3; i++) {
      const ang = rot + (i * Math.PI * 2) / 3
      const ox = Math.cos(ang) * r * 0.5
      if (Math.sin(ang) < -0.2) continue
      g.beginPath()
      g.arc(bx + ox, by + Math.sin(ang) * r * 0.25, r * 0.28, 0, Math.PI * 2)
      g.fill()
    }
  }

  // ───────────── Habillage TV ─────────────

  drawPost(m) {
    const g = this.g
    const vg = g.createRadialGradient(W / 2, H / 2, H * 0.45, W / 2, H / 2, H * 0.95)
    vg.addColorStop(0, 'rgba(0,0,0,0)')
    vg.addColorStop(1, 'rgba(0,0,0,0.45)')
    g.fillStyle = vg
    g.fillRect(0, 0, W, H)
    if (m.phase === 'replay' || m.phase === 'end') {
      g.fillStyle = 'rgba(30,40,80,0.14)'
      g.fillRect(0, 0, W, H)
      g.strokeStyle = 'rgba(255,215,0,0.85)'
      g.lineWidth = 4
      const c = 34
      for (const [x, y, dx, dy] of [[20, 20, 1, 1], [W - 20, 20, -1, 1], [20, H - 20, 1, -1], [W - 20, H - 20, -1, -1]]) {
        g.beginPath()
        g.moveTo(x, y + dy * c)
        g.lineTo(x, y)
        g.lineTo(x + dx * c, y)
        g.stroke()
      }
    }
  }

  scoreAt(m) {
    const sc = this.sc
    const s = [...sc.score0]
    const lim = m.phase === 'main' ? m.a : Infinity
    for (const e of sc.events) if (e.type === 'goal' && e.t <= lim) s[e.team === 'away' ? 1 : 0] += 1
    return s
  }

  clockText(T) {
    let total
    if (this.sc) total = this.sc.clockStart + (this.sc.clockFixed ? 0 : T)
    else total = this.videoInfo.clockStart + T
    const mm = Math.floor(total / 60)
    const ss = Math.floor(total % 60)
    return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`
  }

  drawHud(T, m, opts) {
    const g = this.g
    const st = this.strings
    const replay = m.phase === 'replay' || m.phase === 'end'
    this.drawLogoBug(T, replay)
    if (this.recording) this.drawRec(T)
    const sc = this.sc
    if (m.phase === 'main') {
      const banner = { post: 'post', save: 'save', card: 'red', miss: 'miss' }
      for (const e of sc.events) {
        const dt = m.a - e.t
        if (dt < 0 || dt > 2.3) continue
        let key = banner[e.type]
        if (e.type === 'goal') key = e.owngoal ? 'owngoal' : 'goal'
        if (key) this.drawBanner(st[key], dt, key === 'goal' || key === 'owngoal' ? '#FFD700' : key === 'red' ? '#FF1744' : '#00E676')
      }
    }
    if (sc.tagline && T < 3.2) this.drawTagline(st[sc.tagline] ?? sc.tagline, T)
    const score = this.scoreAt(m)
    this.drawLowerThird(T, opts, `${sc.teams.home.short}`, `${sc.teams.away.short}`, score, sc.teams.home.color, sc.teams.away.color)
    if (m.phase === 'wipe') this.drawWipe(m.wipe)
  }

  drawLogoBug(T, replay) {
    const g = this.g
    g.save()
    g.translate(36, 30)
    g.fillStyle = 'rgba(11,15,25,0.82)'
    roundRect(g, 0, 0, 196, 46, 8)
    g.fill()
    g.fillStyle = '#00E676'
    g.fillRect(0, 40, 196, 6)
    g.font = `italic 900 30px ${FONT}`
    g.textBaseline = 'middle'
    g.textAlign = 'left'
    g.fillStyle = '#00E676'
    g.fillText('GOAL', 14, 21)
    const w = g.measureText('GOAL').width
    g.fillStyle = '#FFFFFF'
    g.fillText('CAST', 14 + w, 21)
    // pastille LIVE / REPLAY
    const label = replay ? this.strings.replay : 'LIVE'
    g.font = `800 18px ${FONT}`
    const lw = g.measureText(label).width + 20
    g.fillStyle = replay ? '#FFD700' : '#FF1744'
    roundRect(g, 206, 8, lw, 28, 6)
    g.fill()
    g.fillStyle = replay ? '#0B0F19' : '#FFFFFF'
    g.fillText(label, 216, 23)
    g.restore()
  }

  drawRec(T) {
    const g = this.g
    const on = Math.floor(T * 2) % 2 === 0
    g.save()
    g.translate(W - 170, 30)
    g.fillStyle = 'rgba(11,15,25,0.82)'
    roundRect(g, 0, 0, 134, 46, 8)
    g.fill()
    g.fillStyle = on ? '#FF1744' : 'rgba(255,23,68,0.25)'
    g.beginPath()
    g.arc(26, 23, 10, 0, Math.PI * 2)
    g.fill()
    if (on) {
      g.shadowColor = '#FF1744'
      g.shadowBlur = 16
      g.beginPath()
      g.arc(26, 23, 6, 0, Math.PI * 2)
      g.fill()
      g.shadowBlur = 0
    }
    g.fillStyle = '#fff'
    g.font = `800 24px ${FONT}`
    g.textBaseline = 'middle'
    g.fillText(this.strings.rec, 46, 24)
    g.font = `600 18px ${FONT}`
    g.fillStyle = '#cbd5e1'
    g.fillText(`${Math.floor(T).toString().padStart(2, '0')}s`, 92, 24)
    g.restore()
  }

  drawBanner(text, dt, color) {
    const g = this.g
    const inP = easeOutBack(dt / 0.35)
    const out = dt > 1.9 ? clamp01((dt - 1.9) / 0.4) : 0
    const alpha = 1 - out
    if (alpha <= 0) return
    g.save()
    g.globalAlpha = alpha
    g.translate(W / 2, 150)
    g.scale(0.6 + 0.4 * inP, 0.6 + 0.4 * inP)
    g.font = `italic 900 92px ${FONT}`
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    const tw = g.measureText(text).width
    g.fillStyle = 'rgba(11,15,25,0.78)'
    g.beginPath()
    g.moveTo(-tw / 2 - 50, -56)
    g.lineTo(tw / 2 + 70, -56)
    g.lineTo(tw / 2 + 50, 56)
    g.lineTo(-tw / 2 - 70, 56)
    g.closePath()
    g.fill()
    g.fillStyle = color
    g.fillRect(-tw / 2 - 66, 50, tw + 130, 7)
    g.shadowColor = color
    g.shadowBlur = 24
    g.fillStyle = color
    g.fillText(text, 0, 4)
    g.shadowBlur = 0
    g.restore()
  }

  drawTagline(text, T) {
    const g = this.g
    const a = T < 0.4 ? T / 0.4 : T > 2.7 ? 1 - (T - 2.7) / 0.5 : 1
    g.save()
    g.globalAlpha = clamp01(a)
    g.font = `800 30px ${FONT}`
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    const tw = g.measureText(text).width + 60
    g.fillStyle = '#FFD700'
    roundRect(g, W / 2 - tw / 2, 96, tw, 46, 6)
    g.fill()
    g.fillStyle = '#0B0F19'
    g.fillText(text, W / 2, 120)
    g.restore()
  }

  drawLowerThird(T, opts, homeShort, awayShort, score, homeColor, awayColor) {
    const g = this.g
    const st = this.strings
    const p = opts.idle ? 1 : easeOut((T - 0.15) / 0.7)
    const x0 = 40 - (1 - p) * 1000
    const y0 = H - 126
    g.save()
    g.textBaseline = 'middle'
    // étiquette EN DIRECT
    g.font = `800 22px ${FONT}`
    const lw = g.measureText(st.live).width + 56
    g.fillStyle = '#00E676'
    g.beginPath()
    g.moveTo(x0, y0)
    g.lineTo(x0 + lw + 14, y0)
    g.lineTo(x0 + lw, y0 + 34)
    g.lineTo(x0, y0 + 34)
    g.closePath()
    g.fill()
    const pulse = 0.5 + 0.5 * Math.sin(T * 6)
    g.fillStyle = `rgba(255,23,68,${0.6 + pulse * 0.4})`
    g.beginPath()
    g.arc(x0 + 20, y0 + 17, 7, 0, Math.PI * 2)
    g.fill()
    g.fillStyle = '#0B0F19'
    g.textAlign = 'left'
    g.fillText(st.live, x0 + 34, y0 + 18)

    // barre principale
    const bw = 600
    const by = y0 + 34
    const bh = 66
    const grd = g.createLinearGradient(x0, 0, x0 + bw, 0)
    grd.addColorStop(0, 'rgba(11,15,25,0.96)')
    grd.addColorStop(1, 'rgba(22,30,46,0.96)')
    g.fillStyle = grd
    g.fillRect(x0, by, bw, bh)
    g.fillStyle = '#00E676'
    g.fillRect(x0, by, 7, bh)
    // nom du commentateur
    let size = 40
    g.font = `800 ${size}px ${FONT}`
    while (g.measureText(this.commentator).width > bw - 50 && size > 20) {
      size -= 2
      g.font = `800 ${size}px ${FONT}`
    }
    g.fillStyle = '#FFFFFF'
    g.fillText(this.commentator, x0 + 24, by + 28)
    g.font = `700 16px ${FONT}`
    g.fillStyle = '#FFD700'
    g.fillText(`🎙  ${st.commentary} · ${st.venue}`, x0 + 24, by + 54)

    // reflet animé
    const sweep = ((T % 6) / 6) * (bw + 300) - 150
    const sg = g.createLinearGradient(x0 + sweep - 80, 0, x0 + sweep + 80, 0)
    sg.addColorStop(0, 'rgba(255,255,255,0)')
    sg.addColorStop(0.5, 'rgba(255,255,255,0.08)')
    sg.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = sg
    g.fillRect(x0, by, bw, bh)

    // score
    const sx = x0 + bw + 8
    const sw = 270
    g.fillStyle = 'rgba(11,15,25,0.96)'
    g.fillRect(sx, by, sw, bh)
    g.fillStyle = homeColor
    g.fillRect(sx + 12, by + 18, 8, 30)
    g.fillStyle = awayColor
    g.fillRect(sx + sw - 20, by + 18, 8, 30)
    g.font = `800 28px ${FONT}`
    g.fillStyle = '#fff'
    g.textAlign = 'left'
    g.fillText(homeShort, sx + 28, by + bh / 2 + 1)
    g.textAlign = 'right'
    g.fillText(awayShort, sx + sw - 28, by + bh / 2 + 1)
    g.textAlign = 'center'
    g.fillStyle = '#FFD700'
    g.font = `900 36px ${FONT}`
    g.fillText(`${score[0]} - ${score[1]}`, sx + sw / 2, by + bh / 2 + 2)

    // chrono
    const cx = sx + sw + 8
    const cw = 120
    g.fillStyle = '#00E676'
    g.fillRect(cx, by, cw, bh)
    g.fillStyle = '#0B0F19'
    g.font = `900 34px ${FONT}`
    g.fillText(this.clockText(T), cx + cw / 2, by + bh / 2 + 2)
    g.restore()
  }

  drawWipe(w) {
    const g = this.g
    const x = -W * 0.6 + w * W * 2.2
    g.save()
    const band = (offset, width, color) => {
      g.fillStyle = color
      g.beginPath()
      g.moveTo(x + offset, 0)
      g.lineTo(x + offset + width, 0)
      g.lineTo(x + offset + width - 260, H)
      g.lineTo(x + offset - 260, H)
      g.closePath()
      g.fill()
    }
    band(-420, 160, '#00E676')
    band(-260, 520, '#0B0F19')
    band(260, 90, '#FFD700')
    g.font = `italic 900 130px ${FONT}`
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillStyle = '#FFD700'
    g.fillText(this.strings.replay, x - 130, H / 2)
    g.restore()
  }

  renderVideo(T, opts) {
    const g = this.g
    const v = this.video
    g.fillStyle = '#000'
    g.fillRect(0, 0, W, H)
    if (v.readyState >= 2 && v.videoWidth) {
      const vr = v.videoWidth / v.videoHeight
      const cr = W / H
      let dw
      let dh
      if (vr > cr) {
        dh = H
        dw = H * vr
      } else {
        dw = W
        dh = W / vr
      }
      g.drawImage(v, (W - dw) / 2, (H - dh) / 2, dw, dh)
    }
    if (opts.hud === false) return
    const vg = g.createLinearGradient(0, H - 220, 0, H)
    vg.addColorStop(0, 'rgba(0,0,0,0)')
    vg.addColorStop(1, 'rgba(0,0,0,0.55)')
    g.fillStyle = vg
    g.fillRect(0, H - 220, W, 220)
    this.drawLogoBug(T, false)
    if (this.recording) this.drawRec(T)
    if (T < 3) this.drawTagline(this.strings.imported, T)
    const info = this.videoInfo
    this.drawLowerThird(T, opts, info.home, info.away, info.score, '#00E676', '#FFD700')
  }
}
