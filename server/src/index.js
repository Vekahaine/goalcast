import express from 'express'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Server } from 'socket.io'
import { BlobStore, Room, LIMITS, generateCode, normalizeCode, sanitizeName } from './rooms.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PORT = Number(process.env.PORT) || 3001

const app = express()
app.disable('x-powered-by')
const server = http.createServer(app)
const io = new Server(server, {
  maxHttpBufferSize: LIMITS.MAX_TAKE_BYTES + 1024 * 1024,
  cors: { origin: true }
})

const store = new BlobStore()
const rooms = new Map()

function createRoom() {
  const code = generateCode(rooms)
  const room = new Room(code, io, store, () => {
    rooms.delete(code)
    store.dropOwner(code)
  })
  rooms.set(code, room)
  return room
}

const validClientId = (id) => typeof id === 'string' && /^[\w-]{8,64}$/.test(id)

// ───────────── HTTP ─────────────

app.get('/api/health', (req, res) => res.json({ ok: true, rooms: rooms.size }))

app.get('/api/rooms/:code', (req, res) => {
  const room = rooms.get(normalizeCode(req.params.code))
  if (!room) return res.status(404).json({ exists: false })
  res.json({ exists: true, players: room.players.size, phase: room.phase, full: room.players.size >= LIMITS.MAX_PLAYERS })
})

// Import vidéo de l'hôte (corps brut, Content-Type = type MIME du fichier)
app.post(
  '/api/rooms/:code/video',
  express.raw({ type: () => true, limit: LIMITS.MAX_VIDEO_BYTES }),
  (req, res) => {
    const room = rooms.get(normalizeCode(req.params.code))
    if (!room) return res.status(404).json({ error: 'not_found' })
    if (!room.isHost(String(req.query.clientId ?? ''))) return res.status(403).json({ error: 'not_host' })
    const mime = String(req.headers['content-type'] ?? 'video/mp4').split(';')[0].trim().toLowerCase()
    if (!mime.startsWith('video/')) return res.status(415).json({ error: 'not_video' })
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) return res.status(400).json({ error: 'empty' })
    // une seule vidéo importée à la fois par salon : on libère les anciennes
    store.dropOwner(room.code, (id, b) => !b.mime.startsWith('video/'))
    const id = store.put(req.body, mime, room.code)
    res.json({ url: `/media/${id}` })
  }
)

/** Sert un blob avec support des requêtes Range (indispensable pour <video>). */
function serveBlob(req, res) {
  const blob = store.get(req.params.id)
  if (!blob) return res.status(404).end()
  const total = blob.buf.length
  res.setHeader('Content-Type', blob.mime)
  res.setHeader('Accept-Ranges', 'bytes')
  res.setHeader('Cache-Control', 'private, max-age=3600')
  const range = req.headers.range
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim())
    if (!m || (m[1] === '' && m[2] === '')) {
      res.status(416).setHeader('Content-Range', `bytes */${total}`)
      return res.end()
    }
    let start
    let end
    if (m[1] === '') {
      start = Math.max(0, total - Number(m[2]))
      end = total - 1
    } else {
      start = Number(m[1])
      end = m[2] === '' ? total - 1 : Math.min(Number(m[2]), total - 1)
    }
    if (start > end || start >= total) {
      res.status(416).setHeader('Content-Range', `bytes */${total}`)
      return res.end()
    }
    res.status(206)
    res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`)
    res.setHeader('Content-Length', end - start + 1)
    return res.end(blob.buf.subarray(start, end + 1))
  }
  res.setHeader('Content-Length', total)
  res.end(blob.buf)
}
app.get('/audio/:id', serveBlob)
app.get('/media/:id', serveBlob)

// Frontend compilé (production)
const dist = path.resolve(__dirname, '../../client/dist')
if (fs.existsSync(dist)) {
  app.use(express.static(dist, { index: false, maxAge: '1h' }))
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/socket.io')) return next()
    res.sendFile(path.join(dist, 'index.html'))
  })
}

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err)
  const tooLarge = err?.type === 'entity.too.large'
  res.status(tooLarge ? 413 : err?.status || 500).json({ error: tooLarge ? 'too_large' : 'server_error' })
})

// ───────────── Socket.io ─────────────

io.on('connection', (socket) => {
  const roomOf = () => (socket.data.code ? rooms.get(socket.data.code) : null)
  const me = () => socket.data.clientId
  let reactWindow = { start: Date.now(), count: 0 }

  function leaveCurrent() {
    const room = roomOf()
    if (room) {
      socket.leave(room.channel)
      room.leave(me())
    }
    socket.data.code = null
  }

  socket.on('time', (cb) => {
    if (typeof cb === 'function') cb(Date.now())
  })

  socket.on('create_room', ({ name, clientId } = {}, cb) => {
    if (!validClientId(clientId)) return cb?.({ error: 'bad_client' })
    leaveCurrent()
    const room = createRoom()
    const r = room.join(socket, clientId, sanitizeName(name))
    cb?.({ ...r, code: room.code })
  })

  socket.on('join_room', ({ code, name, clientId } = {}, cb) => {
    if (!validClientId(clientId)) return cb?.({ error: 'bad_client' })
    const room = rooms.get(normalizeCode(code))
    if (!room) return cb?.({ error: 'not_found' })
    if (socket.data.code && socket.data.code !== room.code) leaveCurrent()
    const r = room.join(socket, clientId, sanitizeName(name))
    cb?.({ ...r, code: room.code })
  })

  socket.on('leave_room', () => leaveCurrent())
  socket.on('set_mic', ({ ok } = {}) => roomOf()?.setMic(me(), ok))
  socket.on('set_settings', (s = {}) => roomOf()?.setSettings(me(), s))
  socket.on('start_game', () => roomOf()?.startGame(me()))
  socket.on('pick_clip', (clip, cb) => {
    const room = roomOf()
    cb?.(room ? room.pickClip(me(), clip) : { error: 'no_room' })
  })
  socket.on('clip_ready', () => roomOf()?.clipReady(me()))

  socket.on('upload_take', (payload = {}, cb) => {
    const room = roomOf()
    if (!room) return cb?.({ error: 'no_room' })
    const data = payload.data
    let buf = null
    if (Buffer.isBuffer(data)) buf = data
    else if (data instanceof ArrayBuffer) buf = Buffer.from(data)
    else if (ArrayBuffer.isView(data)) buf = Buffer.from(data.buffer, data.byteOffset, data.byteLength)
    if (!buf) return cb?.({ error: 'bad_data' })
    const rawMime = String(payload.mime ?? '')
    const mime = /^audio\/[\w.+-]+/.test(rawMime) ? rawMime.split(';')[0] : 'audio/webm'
    cb?.(room.uploadTake(me(), Number(payload.round), buf, mime))
  })

  socket.on('vote', ({ stars } = {}) => roomOf()?.vote(me(), stars))

  socket.on('react', ({ type } = {}) => {
    const now = Date.now()
    if (now - reactWindow.start > 1000) reactWindow = { start: now, count: 0 }
    if (++reactWindow.count > 6) return
    roomOf()?.react(me(), type)
  })

  socket.on('host_skip', () => roomOf()?.skip(me()))
  socket.on('play_again', () => roomOf()?.playAgain(me()))

  socket.on('disconnect', () => {
    const room = roomOf()
    if (room && room.players.get(me())?.socketId === socket.id) room.disconnect(me())
  })
})

server.listen(PORT, () => {
  console.log(`⚽ GOALCAST server → http://localhost:${PORT}`)
  if (!fs.existsSync(dist)) console.log('   (frontend non compilé : lancez "npm run dev" ou "npm run build")')
})
