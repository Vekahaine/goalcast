import { createContext, useContext, useEffect, useMemo, useState } from 'react'

const SettingsCtx = createContext(null)

function load(key, fallback) {
  try {
    const v = localStorage.getItem(key)
    return v == null ? fallback : JSON.parse(v)
  } catch {
    return fallback
  }
}

export function SettingsProvider({ children }) {
  const [name, setName] = useState(() => load('gc_name', ''))
  const [fx, setFx] = useState(() => load('gc_fx', 'tvhd'))
  const [micGain, setMicGain] = useState(() => load('gc_mic_gain', 1))
  const [deviceId, setDeviceId] = useState(() => load('gc_device', ''))
  const [monitor, setMonitor] = useState(() => load('gc_monitor', false))
  const [micOk, setMicOk] = useState(false)

  useEffect(() => localStorage.setItem('gc_name', JSON.stringify(name)), [name])
  useEffect(() => localStorage.setItem('gc_fx', JSON.stringify(fx)), [fx])
  useEffect(() => localStorage.setItem('gc_mic_gain', JSON.stringify(micGain)), [micGain])
  useEffect(() => localStorage.setItem('gc_device', JSON.stringify(deviceId)), [deviceId])
  useEffect(() => localStorage.setItem('gc_monitor', JSON.stringify(monitor)), [monitor])

  const value = useMemo(
    () => ({ name, setName, fx, setFx, micGain, setMicGain, deviceId, setDeviceId, monitor, setMonitor, micOk, setMicOk }),
    [name, fx, micGain, deviceId, monitor, micOk]
  )
  return <SettingsCtx.Provider value={value}>{children}</SettingsCtx.Provider>
}

export const useSettings = () => useContext(SettingsCtx)
