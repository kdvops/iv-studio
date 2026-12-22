import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/barlow/600.css'
import '@fontsource/barlow-condensed/700.css'
import '@fontsource/barlow-condensed/800.css'
import '@fontsource/dm-sans/400.css'
import '@fontsource/dm-sans/600.css'
import '@fontsource/jetbrains-mono/400.css'
import './styles.css'
import './studio.css'
// A browser page has no preload, so the web bridge stands in for it. It installs itself when the module loads and
// does nothing on the desktop, where the preload already put window.ivstudio in place.
import './web-bridge'
import App from './App'
import ErrorBoundary from './components/ErrorBoundary'
import ChatWindow from './components/ChatWindow'
import IncognitoLock from './components/IncognitoLock'

// the chat popped out into its own window opens this page at #chat (main process openChatWindow)
const chatOnly = window.location.hash === '#chat'
// a locked Incognito window opens only the lock page (?guard=lock, src/main/incognitoguard.js), never the app behind it
const lockOnly = new URLSearchParams(window.location.search).get('guard') === 'lock'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary>
      {chatOnly ? <ChatWindow /> : lockOnly ? <IncognitoLock /> : <App />}
    </ErrorBoundary>
  </StrictMode>
)
