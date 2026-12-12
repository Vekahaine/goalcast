import { useI18n } from '../lib/i18n.jsx'
import { useSettings } from '../lib/settings.jsx'

export default function Home({ onSolo, onMulti }) {
  const { t } = useI18n()
  const { name, setName } = useSettings()
  return (
    <div className="max-w-6xl mx-auto px-4 py-8 sm:py-14">
      <section className="grid lg:grid-cols-[1.2fr_1fr] gap-10 items-center">
        <div>
          <div className="inline-flex items-center gap-2 bg-live/15 border border-live/40 text-live rounded-full px-3 py-1 font-display font-bold tracking-widest text-sm mb-5">
            <span className="w-2 h-2 rounded-full bg-live animate-rec" /> LIVE · {t('app.tagline')}
          </div>
          <h1 className="font-display font-black italic leading-[0.85] text-6xl sm:text-8xl tracking-tight">
            {t('home.title1')}
            <br />
            <span className="text-neon drop-shadow-[0_0_25px_rgba(0,230,118,0.45)]">{t('home.title2')}</span>
          </h1>
          <p className="mt-5 text-lg text-gray-300 max-w-xl">{t('home.subtitle')}</p>
          <label className="block mt-7 max-w-md">
            <span className="font-display font-bold tracking-widest text-sm text-gold">{t('home.name')}</span>
            <input
              value={name}
              maxLength={18}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('home.namePh')}
              className="mt-1 w-full bg-pitch-800 border-2 border-pitch-600 focus:border-neon outline-none rounded-xl px-4 py-3 text-xl font-display font-bold tracking-wide"
            />
          </label>
          <ul className="mt-6 grid sm:grid-cols-2 gap-2 text-sm text-gray-300">
            {['home.f1', 'home.f2', 'home.f3', 'home.f4'].map((k) => (
              <li key={k} className="flex items-center gap-2">
                <span className="text-neon">▶</span>
                {t(k)}
              </li>
            ))}
          </ul>
        </div>
        <div className="grid gap-4">
          <ModeCard icon="🎙️" title={t('home.solo.title')} desc={t('home.solo.desc')} cta={t('home.go')} onClick={onSolo} accent="neon" />
          <ModeCard icon="🏟️" title={t('home.multi.title')} desc={t('home.multi.desc')} cta={t('home.go')} onClick={onMulti} accent="gold" />
          <p className="text-xs text-gray-400 text-center">{t('home.headphones')}</p>
        </div>
      </section>
    </div>
  )
}

function ModeCard({ icon, title, desc, cta, onClick, accent }) {
  const neon = accent === 'neon'
  return (
    <button
      type="button"
      onClick={onClick}
      className={`group relative text-left rounded-2xl p-6 border-2 overflow-hidden transition hover:-translate-y-1 ${
        neon ? 'border-neon/50 hover:border-neon hover:shadow-neon' : 'border-gold/50 hover:border-gold hover:shadow-gold'
      } bg-gradient-to-br from-pitch-700 to-pitch-800`}
    >
      <div className={`absolute -right-6 -top-6 w-32 h-32 rounded-full blur-3xl opacity-30 ${neon ? 'bg-neon' : 'bg-gold'}`} />
      <div className="relative flex items-start gap-4">
        <span className="text-5xl">{icon}</span>
        <div className="flex-1">
          <h2 className={`font-display font-black italic text-3xl tracking-wide ${neon ? 'text-neon' : 'text-gold'}`}>{title}</h2>
          <p className="text-gray-300 text-sm mt-1">{desc}</p>
          <span
            className={`inline-block mt-4 font-display font-extrabold tracking-widest px-4 py-1.5 rounded-lg ${
              neon ? 'bg-neon text-pitch' : 'bg-gold text-pitch'
            } group-hover:scale-105 transition`}
          >
            {cta} →
          </span>
        </div>
      </div>
    </button>
  )
}
