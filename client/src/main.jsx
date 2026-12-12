import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import { I18nProvider } from './lib/i18n.jsx'
import { SettingsProvider } from './lib/settings.jsx'
import './index.css'

createRoot(document.getElementById('root')).render(
  <I18nProvider>
    <SettingsProvider>
      <App />
    </SettingsProvider>
  </I18nProvider>
)
