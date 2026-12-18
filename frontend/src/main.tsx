import { QueryClientProvider } from '@tanstack/react-query'
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { ToastProvider } from './components/ui'
import { AuthProvider } from './lib/auth'
import { CACHE_MAX_AGE, CACHE_VERSION, createQueryClient, persister, startConnectivityProbe } from './lib/offline'
import { startUpdateChecks } from './lib/update'
import './index.css'

const qc = createQueryClient()
startConnectivityProbe()
startUpdateChecks(qc)

const persist = 'indexedDB' in window
const Provider = ({ children }: { children: React.ReactNode }) =>
  persist ? (
    <PersistQueryClientProvider
      client={qc}
      persistOptions={{ persister, maxAge: CACHE_MAX_AGE, buster: CACHE_VERSION }}
      // Les modifications faites hors ligne avant la fermeture de l'appli repartent au démarrage
      // (sans attendre : hors ligne, la promesse ne se résout qu'au retour du réseau,
      // et l'appli resterait bloquée sur l'écran de chargement)
      onSuccess={() => {
        void qc.resumePausedMutations()
      }}
    >
      {children}
    </PersistQueryClientProvider>
  ) : (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  )

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Provider>
      <AuthProvider>
        <ToastProvider>
          <App />
        </ToastProvider>
      </AuthProvider>
    </Provider>
  </StrictMode>,
)
