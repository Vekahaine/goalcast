import { useState } from 'react'
import LangSwitch from './components/LangSwitch.jsx'
import Home from './pages/Home.jsx'
import Multi from './pages/Multi.jsx'
import Solo from './pages/Solo.jsx'
import { useI18n } from './lib/i18n.jsx'

const initialRoom = new URLSearchParams(window.location.search).get('room')

export default function App() {
  const { t } = useI18n()
  const [view, setView] = useState(initialRoom ? 'multi' : 'home')
  const go = (v) => {
    if (v !== 'multi') window.history.replaceState(null, '', window.location.pathname)
    setView(v)
  }
  return (
    <div className="min-h-screen bg-pitch text-white bg-[radial-gradient(ellipse_at_top,rgba(0,230,118,0.10),transparent_55%)]">
      <header className="sticky top-0 z-40 border-b border-pitch-600/70 bg-pitch/85 backdrop-blur">
        <div className="max-w-7xl mx-auto px-4 h-16 flex items-center gap-4">
          <button type="button" onClick={() => go('home')} className="flex items-center gap-2 group">
            <span className="w-9 h-9 rounded-lg bg-neon text-pitch flex items-center justify-center text-xl shadow-neon group-hover:rotate-12 transition">🎙️</span>
            <span className="font-display font-black italic text-2xl tracking-tight leading-none">
              <span className="text-neon">GOAL</span>CAST
              <span className="block text-[10px] not-italic font-bold tracking-[0.35em] text-gold">LA CABINE</span>
            </span>
          </button>
          <nav className="hidden sm:flex items-center gap-1 ml-4">
            {[
              ['home', 'nav.home'],
              ['solo', 'nav.solo'],
              ['multi', 'nav.multi']
            ].map(([v, k]) => (
              <button
                key={v}
                type="button"
                onClick={() => go(v)}
                className={`font-display font-bold tracking-widest px-3 py-1.5 rounded-lg transition ${
                  view === v ? 'bg-pitch-700 text-neon' : 'text-gray-400 hover:text-white'
                }`}
              >
                {t(k)}
              </button>
            ))}
          </nav>
          <div className="flex-1" />
          <LangSwitch />
        </div>
      </header>
      <main>
        {view === 'home' && <Home onSolo={() => go('solo')} onMulti={() => go('multi')} />}
        {view === 'solo' && <Solo />}
        {view === 'multi' && <Multi initialCode={initialRoom ?? ''} />}
      </main>
      <footer className="text-center text-xs text-gray-600 py-8">GOALCAST · {t('app.tagline')}</footer>
    </div>
  )
}
