import '@fontsource-variable/figtree/index.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'
import './app.css'
import { ConfirmDialog } from './components/confirm.tsx'
import { Toasts } from './components/toasts.tsx'
import { StateProvider } from './state.tsx'

const root = document.getElementById('root') as HTMLElement
createRoot(root).render(
  <StrictMode>
    <StateProvider>
      <App />
    </StateProvider>
    <ConfirmDialog />
    <Toasts />
  </StrictMode>,
)
