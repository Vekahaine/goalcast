import { useCallback, useEffect, useRef, useState } from 'react'
import { emitAck, getClientId, socket, syncClock } from './socket.js'

const SESSION_KEY = 'gc_room_session'

/** Connexion Socket.io, état du salon, réactions en direct et reconnexion automatique. */
export function useRoom() {
  const [room, setRoom] = useState(null)
  const [connected, setConnected] = useState(socket.connected)
  const [reactions, setReactions] = useState([])
  const [notice, setNotice] = useState('')
  const me = useRef(getClientId()).current

  useEffect(() => {
    const onConnect = async () => {
      setConnected(true)
      await syncClock()
      const saved = JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null')
      if (saved?.code) {
        const res = await emitAck('join_room', { code: saved.code, name: saved.name, clientId: me })
        if (res.error) {
          sessionStorage.removeItem(SESSION_KEY)
          setRoom(null)
        }
      }
    }
    const onDisconnect = () => setConnected(false)
    const onState = (s) => setRoom(s)
    const onReaction = (r) => setReactions((cur) => [...cur.slice(-30), { ...r, at: Date.now() }])
    const onClosed = () => {
      sessionStorage.removeItem(SESSION_KEY)
      setRoom(null)
      setNotice('multi.closed')
    }
    socket.on('connect', onConnect)
    socket.on('disconnect', onDisconnect)
    socket.on('room_state', onState)
    socket.on('reaction', onReaction)
    socket.on('room_closed', onClosed)
    if (!socket.connected) socket.connect()
    else onConnect()
    const resync = setInterval(() => socket.connected && syncClock(), 60000)
    return () => {
      socket.off('connect', onConnect)
      socket.off('disconnect', onDisconnect)
      socket.off('room_state', onState)
      socket.off('reaction', onReaction)
      socket.off('room_closed', onClosed)
      clearInterval(resync)
    }
  }, [me])

  const create = useCallback(
    async (name) => {
      setNotice('')
      const res = await emitAck('create_room', { name, clientId: me })
      if (res.ok) sessionStorage.setItem(SESSION_KEY, JSON.stringify({ code: res.code, name }))
      return res
    },
    [me]
  )

  const join = useCallback(
    async (code, name) => {
      setNotice('')
      const res = await emitAck('join_room', { code, name, clientId: me })
      if (res.ok) sessionStorage.setItem(SESSION_KEY, JSON.stringify({ code: res.code, name }))
      return res
    },
    [me]
  )

  const leave = useCallback(() => {
    sessionStorage.removeItem(SESSION_KEY)
    socket.emit('leave_room')
    setRoom(null)
  }, [])

  const emit = useCallback((event, payload, cb) => socket.emit(event, payload, cb), [])

  return { room, me, connected, reactions, notice, create, join, leave, emit }
}
