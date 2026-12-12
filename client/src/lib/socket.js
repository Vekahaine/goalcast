import { io } from 'socket.io-client'

export const socket = io({ autoConnect: false, transports: ['websocket', 'polling'] })

let offset = 0

/** Heure serveur estimée (ms). */
export const serverNow = () => Date.now() + offset
/** Convertit un horodatage serveur en horodatage local (Date.now()). */
export const toLocal = (serverMs) => serverMs - offset

function sample() {
  return new Promise((resolve) => {
    const t0 = Date.now()
    const timer = setTimeout(() => resolve(null), 3000)
    socket.emit('time', (srv) => {
      clearTimeout(timer)
      const t1 = Date.now()
      resolve({ rtt: t1 - t0, offset: srv - (t0 + t1) / 2 })
    })
  })
}

/** Synchronisation d'horloge façon NTP : on garde l'échantillon au plus petit aller-retour. */
export async function syncClock() {
  const samples = []
  for (let i = 0; i < 6; i++) {
    const s = await sample()
    if (s) samples.push(s)
  }
  if (samples.length) {
    samples.sort((a, b) => a.rtt - b.rtt)
    offset = samples[0].offset
  }
  return offset
}

export function getClientId() {
  let id = localStorage.getItem('gc_client_id')
  if (!id || !/^[\w-]{8,64}$/.test(id)) {
    id = (crypto.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`).replace(/[^\w-]/g, '')
    localStorage.setItem('gc_client_id', id)
  }
  return id
}

export function emitAck(event, payload, timeout = 15000) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ error: 'timeout' }), timeout)
    socket.emit(event, payload, (res) => {
      clearTimeout(timer)
      resolve(res ?? {})
    })
  })
}
