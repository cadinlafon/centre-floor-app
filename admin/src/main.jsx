import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import ErrorBoundary from '@shared/components/ErrorBoundary.jsx'
import { reloadOnceForStaleBuild } from '@shared/utils/staleBuild.js'
import { applyTheme, getTheme } from '@shared/utils/theme.js'
import { installErrorReporting } from './lib/errorReporting.js'

applyTheme(getTheme())
installErrorReporting()

// Vite fires this when a hashed chunk 404s because a newer build was deployed.
window.addEventListener('vite:preloadError', (event) => {
  if (reloadOnceForStaleBuild()) event.preventDefault();
});

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)
