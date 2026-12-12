import { useI18n } from '../lib/i18n.jsx'

export default function LangSwitch() {
  const { lang, setLang } = useI18n()
  return (
    <div className="flex items-center font-display font-bold text-lg tracking-wider select-none" role="group" aria-label="Language">
      <span className="text-gray-500">[</span>
      {['fr', 'en'].map((l, i) => (
        <span key={l} className="flex items-center">
          {i > 0 && <span className="text-gray-500 px-1">|</span>}
          <button
            type="button"
            onClick={() => setLang(l)}
            aria-pressed={lang === l}
            className={`px-1.5 transition ${lang === l ? 'text-neon drop-shadow-[0_0_8px_rgba(0,230,118,0.7)]' : 'text-gray-400 hover:text-white'}`}
          >
            {l.toUpperCase()}
          </button>
        </span>
      ))}
      <span className="text-gray-500">]</span>
    </div>
  )
}
