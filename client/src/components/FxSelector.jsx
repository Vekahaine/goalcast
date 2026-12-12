import { FX_ICONS, FX_IDS } from '../audio/voiceFx.js'
import { useI18n } from '../lib/i18n.jsx'

export default function FxSelector({ value, onChange, disabled, compact }) {
  const { t } = useI18n()
  return (
    <div>
      <h3 className="font-display font-bold tracking-widest text-gold text-sm mb-2">{t('fx.title')}</h3>
      <div className={`grid gap-2 ${compact ? 'grid-cols-2' : 'grid-cols-2'}`}>
        {FX_IDS.map((id) => (
          <button
            key={id}
            type="button"
            disabled={disabled}
            onClick={() => onChange(id)}
            className={`text-left rounded-lg border px-3 py-2 transition disabled:opacity-40 ${
              value === id ? 'border-neon bg-neon/10 shadow-neon' : 'border-pitch-600 bg-pitch-800 hover:border-gray-500'
            }`}
          >
            <div className="flex items-center gap-2">
              <span className="text-lg">{FX_ICONS[id]}</span>
              <span className="font-display font-bold text-sm leading-tight">{t(`fx.${id}`)}</span>
            </div>
            {!compact && <p className="text-[11px] text-gray-400 mt-0.5 leading-snug">{t(`fx.${id}.d`)}</p>}
          </button>
        ))}
      </div>
    </div>
  )
}
