import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import ErrorBoundary from './components/ErrorBoundary.jsx'
import { reloadOnceForStaleBuild } from './utils/staleBuild.js'
import { registerSW } from 'virtual:pwa-register'
import { applyTheme, getTheme } from './utils/theme.js'
import { startChooser } from './lib/appChooser.js'

applyTheme(getTheme())
startChooser() // admins: Member App or Admin?

// Vite fires this when a hashed chunk 404s because a newer build was deployed.
window.addEventListener('vite:preloadError', (event) => {
  if (reloadOnceForStaleBuild()) event.preventDefault();
});

registerSW({ immediate: true })
createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)
