import React from 'react';
import ReactDOM from 'react-dom/client';
import './tv.css';
import { initNativeTvAdapters } from './native-tv-adapters';
import { AuthProvider } from './tv-auth-shim';
import ClaquetTvPage from '../../../web/src/app/tv/page';

interface TVErrorBoundaryState {
  hasError: boolean;
}

class TVErrorBoundary extends React.Component<
  { children: React.ReactNode },
  TVErrorBoundaryState
> {
  state: TVErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): TVErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error): void {
    console.error('[Claquet TV+] Erro de renderização:', error);
    (window as { ClaquetNativeApp?: { hideSplash?: () => void } }).ClaquetNativeApp?.hideSplash?.();
  }

  componentDidUpdate(_prevProps: { children: React.ReactNode }, prevState: TVErrorBoundaryState): void {
    if (this.state.hasError && !prevState.hasError) {
      window.addEventListener('keydown', this.handleErrorKeyDown, true);
    }
  }

  componentWillUnmount(): void {
    window.removeEventListener('keydown', this.handleErrorKeyDown, true);
  }

  private handleErrorKeyDown = (e: KeyboardEvent): void => {
    const code = e.keyCode || e.which;
    if (e.key === 'Enter' || e.key === 'DPadCenter' || code === 13 || code === 23) {
      e.preventDefault();
      window.location.reload();
    }
  };

  render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="flex min-h-screen flex-col items-center justify-center bg-[#09090b] p-8 text-center text-white"
        >
          <h1 className="text-2xl font-extrabold">Algo deu errado no Claquet TV+</h1>
          <p className="mt-2 max-w-md text-sm text-slate-300">
            Recarregue a interface para restaurar a navegação por controle remoto.
          </p>
          <button
            type="button"
            autoFocus
            aria-label="Recarregar Claquet TV+"
            onClick={() => window.location.reload()}
            className="mt-6 touch-manipulation rounded-xl bg-[#0064FF] px-6 py-3 text-sm font-bold text-white focus:outline-none focus:ring-2 focus:ring-white"
          >
            Recarregar Claquet TV+
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

initNativeTvAdapters();

const rootEl = document.getElementById('root');
if (rootEl) {
  ReactDOM.createRoot(rootEl).render(
    <React.StrictMode>
      <TVErrorBoundary>
        <AuthProvider>
          <ClaquetTvPage />
        </AuthProvider>
      </TVErrorBoundary>
    </React.StrictMode>,
  );
}
