/**
 * Fenster erst bei Bedarf laden: `lazyWindow` holt eine Komponente beim ersten Anzeigen
 * (eigenes Paket im Build), zeigt solange einen Hinweis und fängt Fehler ab. Ohne die
 * Fehlergrenze würde ein fehlgeschlagener Nachlade-Versuch die ganze Oberfläche beenden.
 */
import { Component, Suspense, lazy, useState, type ComponentType, type CSSProperties, type ReactNode } from 'react';

/** Mittig über der Welt, über den schwebenden Fenstern (z-index 3–4, siehe core/windowStack.ts). */
const BOX: CSSProperties = { position: 'absolute', left: '50%', top: '40%', transform: 'translate(-50%, -50%)', zIndex: 5, maxWidth: 'calc(100vw - 32px)' };

interface BoundaryProps {
  children: ReactNode;
  /** Wird nach jedem Fehler aufgerufen, bevor ein neuer Versuch möglich ist. */
  onError: () => void;
  /** Zeichnet den Inhalt neu (mit frischem Ladeversuch). */
  onRetry: () => void;
  onClose: () => void;
}

class WindowBoundary extends Component<BoundaryProps, { failed: boolean; failures: number }> {
  state = { failed: false, failures: 0 };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  componentDidCatch(error: unknown): void {
    console.warn('[ui] Fenster konnte nicht geladen werden', error);
    this.props.onError();
    this.setState((s) => ({ failures: s.failures + 1 }));
  }

  private retry = (): void => {
    this.props.onRetry();
    this.setState({ failed: false });
  };

  render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="cp-panel" role="alert" data-testid="lazy-error" style={BOX}>
        <div className="cp-title">Dieses Fenster konnte nicht geladen werden</div>
        <p className="cp-muted">
          {this.state.failures > 1 ? 'Es klappt weiterhin nicht. Vielleicht gibt es eine neue Version – dann hilft es, die ganze Seite neu zu laden.' : 'Bitte die Verbindung prüfen und noch einmal versuchen.'}
        </p>
        <div className="cp-row">
          <button type="button" className="cp-button cp-button-primary" data-testid="lazy-retry" onClick={this.retry}>
            Neu laden
          </button>
          {this.state.failures > 1 && (
            <button type="button" className="cp-button" data-testid="lazy-reload-page" onClick={() => window.location.reload()}>
              Ganze Seite neu laden
            </button>
          )}
          <button type="button" className="cp-button" data-testid="lazy-close" onClick={this.props.onClose}>
            Schließen
          </button>
        </div>
      </div>
    );
  }
}

/**
 * Macht aus einer Ladefunktion eine Komponente. Auf Modulebene aufrufen, nicht beim Rendern.
 * `close` schließt das Fenster von der Fehlermeldung aus (der Zustand „offen“ liegt beim Aufrufer).
 */
export function lazyWindow<P extends object>(load: () => Promise<ComponentType<P>>, close: (props: P) => void): ComponentType<P> {
  // React merkt sich auch Fehlschläge, deshalb braucht jeder neue Versuch ein neues lazy().
  const create = () => lazy(async () => ({ default: (await load()) as ComponentType<object> }));
  let Inner = create();
  return function LazyWindow(props: P) {
    const [, setAttempt] = useState(0);
    return (
      <WindowBoundary onError={() => { Inner = create(); }} onRetry={() => setAttempt((n) => n + 1)} onClose={() => close(props)}>
        <Suspense fallback={<div className="cp-panel cp-muted" role="status" data-testid="lazy-loading" style={BOX}>Wird geladen …</div>}>
          <Inner {...props} />
        </Suspense>
      </WindowBoundary>
    );
  };
}
