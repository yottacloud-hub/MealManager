import { RefreshCw, TriangleAlert } from 'lucide-react'
import { Component, type ReactNode } from 'react'
import { Button } from './ui'

/**
 * Si une page plante, on affiche un message plutôt qu'une page blanche ;
 * les onglets restent utilisables (la clé change à chaque page : l'erreur s'efface).
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error) {
    console.error(error)
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-4 py-20 text-center">
        <div className="flex size-14 items-center justify-center rounded-2xl bg-accent-soft text-accent">
          <TriangleAlert className="size-6" />
        </div>
        <div>
          <h2 className="font-display text-xl font-semibold">Cette page a rencontré un problème</h2>
          <p className="mt-1 text-sm text-muted">Rechargez l’application ; si le problème revient, signalez-le.</p>
          <p className="mt-3 font-mono text-xs break-all text-muted/80">{this.state.error.message}</p>
        </div>
        <Button onClick={() => window.location.reload()}>
          <RefreshCw className="size-4" /> Recharger
        </Button>
      </div>
    )
  }
}
