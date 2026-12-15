'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useClerk } from '@clerk/nextjs';
import {
  Bookmark,
  BookmarkCheck,
  Check,
  Film,
  Loader2,
  LogIn,
  Play,
  Popcorn,
  QrCode,
  RefreshCw,
  Search,
  ThumbsDown,
  ThumbsUp,
  Tv,
  User,
  X,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import {
  getCinestreamCatalog,
  type CinestreamCatalogItem,
  type CinestreamCatalogShelf,
} from '@/lib/cinestream-api';
import { apiRequest } from '@/lib/api';

const TV_STREAMING_SERVICES = [
  {
    catalogId: 'streaming.nfx',
    name: 'Netflix',
    logoUrl: 'https://image.tmdb.org/t/p/w92/pbpMk2JmcoNnQwx5JGpXngfoWtp.jpg',
  },
  {
    catalogId: 'streaming.amp',
    name: 'Prime Video',
    logoUrl: 'https://image.tmdb.org/t/p/w92/pvske1MyAoymrs5bguRfVqYiM9a.jpg',
  },
  {
    catalogId: 'streaming.dnp',
    name: 'Disney+',
    logoUrl: 'https://image.tmdb.org/t/p/w92/97yvRBw1GzX7fXprcF80er19ot.jpg',
  },
  {
    catalogId: 'streaming.hbm',
    name: 'HBO Max',
    logoUrl: 'https://image.tmdb.org/t/p/w92/jbe4gVSfRlbPTdESXhEKpornsfu.jpg',
  },
  {
    catalogId: 'streaming.atp',
    name: 'Apple TV+',
    logoUrl: 'https://image.tmdb.org/t/p/w92/2E03IAZsX4ZaUqM7tXlctEPMGWS.jpg',
  },
  {
    catalogId: 'streaming.pmp',
    name: 'Paramount+',
    logoUrl: 'https://image.tmdb.org/t/p/w92/h5DcR0J2EESLitnhR8xLG1QymTE.jpg',
  },
  {
    catalogId: 'streaming.gop',
    name: 'Globoplay',
    logoUrl: 'https://image.tmdb.org/t/p/w92/7rwgEs15tFwyR9NPQ5vpzxTj19Q.jpg',
  },
  {
    catalogId: 'streaming.cru',
    name: 'Crunchyroll',
    logoUrl: 'https://image.tmdb.org/t/p/w92/fzN5Jok5Ig1eJ7gyNGoMhnLSCfh.jpg',
  },
];

// CSS3 puro compatível com navegadores antigos de Smart TV (Samsung Tizen 4-7 / LG webOS 4-6)
const TV_COMPAT_STYLES = `
  .ctv-root {
    min-height: 100vh;
    background: #050811;
    color: #ffffff;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
    box-sizing: border-box;
    padding-bottom: 48px;
  }
  .ctv-root *, .ctv-root *::before, .ctv-root *::after {
    box-sizing: border-box;
  }
  .ctv-header {
    position: sticky;
    top: 0;
    z-index: 30;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding: 18px 36px;
    background: rgba(7, 12, 26, 0.96);
    border-bottom: 1px solid rgba(255, 255, 255, 0.12);
  }
  .ctv-brand-row {
    display: flex;
    align-items: center;
    gap: 24px;
  }
  .ctv-brand {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .ctv-brand-icon {
    width: 44px;
    height: 44px;
    border-radius: 12px;
    background: #0064ff;
    color: #ffffff;
    display: flex;
    align-items: center;
    justify-content: center;
    box-shadow: 0 0 24px rgba(0, 100, 255, 0.55);
  }
  .ctv-brand-title {
    margin: 0;
    font-size: 20px;
    font-weight: 800;
    color: #ffffff;
  }
  .ctv-brand-sub {
    margin: 0;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: #94a3b8;
  }
  .ctv-nav {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .ctv-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    padding: 10px 18px;
    border-radius: 12px;
    border: 2px solid rgba(255, 255, 255, 0.14);
    background: rgba(255, 255, 255, 0.08);
    color: #e2e8f0;
    font-size: 15px;
    font-weight: 700;
    cursor: pointer;
    text-decoration: none;
    transition: transform 0.12s ease, background 0.12s ease, border-color 0.12s ease;
  }
  .ctv-btn:focus, .ctv-btn:hover {
    outline: none;
    border-color: #ffffff;
    background: rgba(255, 255, 255, 0.2);
    transform: scale(1.04);
  }
  .ctv-btn-primary {
    background: #0064ff;
    border-color: #3b82f6;
    color: #ffffff;
  }
  .ctv-btn-primary:focus, .ctv-btn-primary:hover {
    background: #1d75ff;
    border-color: #ffffff;
  }
  .ctv-btn-emerald {
    background: #10b981;
    border-color: #34d399;
    color: #020617;
  }
  .ctv-btn-emerald:focus, .ctv-btn-emerald:hover {
    background: #34d399;
    border-color: #ffffff;
  }
  .ctv-btn-active {
    background: #ffffff;
    border-color: #ffffff;
    color: #020617;
  }
  .ctv-btn-active:focus, .ctv-btn-active:hover {
    background: #e2e8f0;
    border-color: #0064ff;
  }
  .ctv-search-form {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .ctv-input {
    width: 240px;
    padding: 10px 14px;
    border-radius: 12px;
    border: 2px solid rgba(255, 255, 255, 0.18);
    background: rgba(255, 255, 255, 0.09);
    color: #ffffff;
    font-size: 15px;
  }
  .ctv-input:focus {
    outline: none;
    border-color: #0064ff;
    background: rgba(255, 255, 255, 0.16);
  }
  .ctv-main {
    max-width: 1680px;
    margin: 0 auto;
    padding: 28px 36px;
  }
  .ctv-filters {
    display: flex;
    flex-direction: column;
    gap: 14px;
    margin-bottom: 28px;
  }
  .ctv-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
  }
  .ctv-streaming-row {
    display: flex;
    flex-wrap: nowrap;
    overflow-x: auto;
    gap: 10px;
    padding-bottom: 6px;
  }
  .ctv-svc-logo {
    width: 28px;
    height: 28px;
    border-radius: 6px;
    object-fit: cover;
  }
  .ctv-shelf {
    margin-bottom: 36px;
  }
  .ctv-shelf-title {
    margin: 0 0 14px 0;
    font-size: 22px;
    font-weight: 800;
    color: #ffffff;
  }
  .ctv-grid {
    display: flex;
    flex-wrap: wrap;
    gap: 16px;
  }
  .ctv-card {
    width: 185px;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    border-radius: 14px;
    border: 3px solid rgba(255, 255, 255, 0.1);
    background: #0d152a;
    padding: 0;
    text-align: left;
    cursor: pointer;
    transition: transform 0.14s ease, border-color 0.14s ease, box-shadow 0.14s ease;
  }
  .ctv-card:focus, .ctv-card:hover {
    outline: none;
    transform: scale(1.07);
    border-color: #ffffff;
    box-shadow: 0 0 0 4px #0064ff, 0 18px 36px rgba(0, 0, 0, 0.8);
    z-index: 5;
  }
  .ctv-poster-box {
    width: 100%;
    height: 270px;
    background: #111827;
    overflow: hidden;
  }
  .ctv-poster {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
  .ctv-card-body {
    padding: 10px 12px;
  }
  .ctv-card-title {
    margin: 0;
    font-size: 14px;
    font-weight: 700;
    color: #ffffff;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .ctv-card-meta {
    margin: 4px 0 0 0;
    font-size: 12px;
    color: #94a3b8;
  }
  .ctv-overlay {
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 60;
    background: rgba(0, 0, 0, 0.84);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
  }
  .ctv-modal {
    width: 100%;
    max-width: 680px;
    border-radius: 22px;
    border: 2px solid rgba(255, 255, 255, 0.18);
    background: #0b1326;
    padding: 28px;
    box-shadow: 0 24px 64px rgba(0, 0, 0, 0.9);
  }
  .ctv-modal-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    margin-bottom: 16px;
  }
  .ctv-qr-box {
    display: inline-block;
    background: #ffffff;
    padding: 12px;
    border-radius: 16px;
    margin: 14px 0;
  }
  .ctv-code-box {
    border-radius: 16px;
    border: 2px solid rgba(0, 100, 255, 0.5);
    background: rgba(0, 100, 255, 0.18);
    padding: 14px;
    margin: 14px 0;
    font-family: monospace;
    font-size: 38px;
    font-weight: 800;
    letter-spacing: 0.25em;
    color: #ffffff;
  }
  .ctv-rating-box {
    margin-top: 18px;
    padding: 16px;
    border-radius: 16px;
    border: 1px solid rgba(255, 255, 255, 0.12);
    background: rgba(255, 255, 255, 0.05);
  }
  .ctv-profile-box {
    max-width: 760px;
    margin: 24px auto;
    padding: 32px;
    border-radius: 20px;
    border: 1px solid rgba(255, 255, 255, 0.14);
    background: #0b1224;
  }
`;

function getPosterUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  if (/^https?:\/\//i.test(path)) return path;
  return `https://image.tmdb.org/t/p/w342${path.startsWith('/') ? path : `/${path}`}`;
}

export default function ClaquetTvPage() {
  const router = useRouter();
  const clerk = useClerk();
  const { user, isAuthenticated, isLoading: authLoading } = useAuth();

  const [activeTab, setActiveTab] = useState<'stream' | 'profile'>('stream');
  const [mediaType, setMediaType] = useState<'ALL' | 'MOVIE' | 'SERIES'>('ALL');
  const [selectedStreamingId, setSelectedStreamingId] = useState<string | undefined>(undefined);
  const [searchInput, setSearchInput] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [shelves, setShelves] = useState<CinestreamCatalogShelf[]>([]);
  const [loading, setLoading] = useState(true);

  // Login simplificado na TV (QR Code + código de 6 dígitos)
  const [pairModalOpen, setPairModalOpen] = useState(false);
  const [pairCode, setPairCode] = useState<string | null>(null);
  const [pairUrl, setPairUrl] = useState<string | null>(null);
  const [pairStatus, setPairStatus] = useState<'idle' | 'loading' | 'waiting' | 'signing_in' | 'error'>('idle');
  const [pairError, setPairError] = useState<string | null>(null);

  // Modal de ações rápidas do título selecionado
  const [selectedItem, setSelectedItem] = useState<CinestreamCatalogItem | null>(null);
  const [ratingBuckets, setRatingBuckets] = useState<number>(4);
  const [likedState, setLikedState] = useState<boolean | null>(null);
  const [inWatchlist, setInWatchlist] = useState(false);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [savingAction, setSavingAction] = useState(false);

  const startTvPairing = useCallback(async () => {
    setPairStatus('loading');
    setPairError(null);
    try {
      const res = await apiRequest<{ code: string; pairUrl: string; expiresInSeconds: number }>(
        '/auth/tv-pair/start',
        { method: 'POST' },
      );
      setPairCode(res.code);
      setPairUrl(res.pairUrl);
      setPairStatus('waiting');
    } catch {
      setPairStatus('error');
      setPairError('Não foi possível gerar o código agora. Tente novamente.');
    }
  }, []);

  useEffect(() => {
    if (!pairModalOpen || pairStatus !== 'waiting' || !pairCode) return undefined;
    let cancelled = false;
    const interval = setInterval(async () => {
      try {
        const res = await apiRequest<{ status: 'pending' | 'approved' | 'expired'; signInToken?: string }>(
          `/auth/tv-pair/status?code=${encodeURIComponent(pairCode)}`,
        );
        if (cancelled) return;
        if (res.status === 'expired') {
          setPairStatus('error');
          setPairError('Código expirado. Gere um novo código.');
          return;
        }
        if (res.status === 'approved' && res.signInToken) {
          setPairStatus('signing_in');
          clearInterval(interval);
          try {
            const signInAttempt = await clerk.client?.signIn.create({
              strategy: 'ticket',
              ticket: res.signInToken,
            });
            if (signInAttempt?.createdSessionId) {
              await clerk.setActive({ session: signInAttempt.createdSessionId });
              setPairModalOpen(false);
              window.location.reload();
            } else {
              setPairStatus('error');
              setPairError('Sessão não pôde ser ativada. Tente novamente.');
            }
          } catch {
            setPairStatus('error');
            setPairError('Erro ao concluir login na TV. Tente novamente.');
          }
        }
      } catch {
        // Ignore transient poll errors
      }
    }, 2500);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [pairModalOpen, pairStatus, pairCode, clerk]);

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getCinestreamCatalog({
        type: mediaType,
        q: appliedQuery || undefined,
        streamingCatalogId: selectedStreamingId,
        source: 'tmdb',
      });
      if (appliedQuery && res.searchResults?.length) {
        setShelves([
          {
            id: 'tv-search-results',
            title: `Resultados para "${appliedQuery}"`,
            items: res.searchResults,
          },
        ]);
      } else {
        setShelves(res.shelves ?? []);
      }
    } catch {
      setShelves([]);
    } finally {
      setLoading(false);
    }
  }, [mediaType, appliedQuery, selectedStreamingId]);

  useEffect(() => {
    if (activeTab === 'stream') {
      void loadCatalog();
    }
  }, [activeTab, loadCatalog]);

  // Motor de navegação espacial por controle remoto (Setas + OK + Voltar Tizen 10009 / webOS 461 / Escape)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const keyCode = e.keyCode;
      const isBack =
        e.key === 'Escape' ||
        e.key === 'Backspace' ||
        keyCode === 10009 || // Samsung Tizen Return
        keyCode === 461; // LG webOS Back

      if (isBack) {
        if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
        if (selectedItem) {
          e.preventDefault();
          setSelectedItem(null);
          return;
        }
        if (pairModalOpen) {
          e.preventDefault();
          setPairModalOpen(false);
          return;
        }
        return;
      }

      const dir =
        e.key === 'ArrowUp' || keyCode === 38
          ? 'up'
          : e.key === 'ArrowDown' || keyCode === 40
            ? 'down'
            : e.key === 'ArrowLeft' || keyCode === 37
              ? 'left'
              : e.key === 'ArrowRight' || keyCode === 39
                ? 'right'
                : null;
      if (!dir) return;

      const activeEl = document.activeElement as HTMLElement | null;
      if (activeEl?.tagName === 'INPUT' && (dir === 'left' || dir === 'right')) {
        return;
      }

      const scope: ParentNode =
        document.querySelector('[role="dialog"]') ?? document.querySelector('.ctv-root') ?? document;
      const focusables = Array.from(
        scope.querySelectorAll<HTMLElement>(
          'button:not([disabled]), a[href], input:not([disabled])',
        ),
      ).filter((el) => el.offsetParent !== null);

      if (focusables.length === 0) return;

      if (!activeEl || !focusables.includes(activeEl)) {
        e.preventDefault();
        focusables[0].focus();
        return;
      }

      const cur = activeEl.getBoundingClientRect();
      const curCx = cur.left + cur.width / 2;
      const curCy = cur.top + cur.height / 2;

      let best: HTMLElement | null = null;
      let bestScore = Infinity;

      for (const candidate of focusables) {
        if (candidate === activeEl) continue;
        const r = candidate.getBoundingClientRect();
        const cx = r.left + r.width / 2;
        const cy = r.top + r.height / 2;
        const dx = cx - curCx;
        const dy = cy - curCy;

        if (dir === 'right' && dx <= 8) continue;
        if (dir === 'left' && dx >= -8) continue;
        if (dir === 'down' && dy <= 8) continue;
        if (dir === 'up' && dy >= -8) continue;

        const primary = dir === 'left' || dir === 'right' ? Math.abs(dx) : Math.abs(dy);
        const secondary = dir === 'left' || dir === 'right' ? Math.abs(dy) : Math.abs(dx);
        const score = primary + secondary * 2.2;
        if (score < bestScore) {
          bestScore = score;
          best = candidate;
        }
      }

      if (best) {
        e.preventDefault();
        best.focus();
        if (typeof best.scrollIntoView === 'function') {
          best.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedItem, pairModalOpen]);

  const handleOpenItem = (item: CinestreamCatalogItem) => {
    setSelectedItem(item);
    setActionMessage(null);
    setLikedState(null);
    setRatingBuckets(4);
    setInWatchlist(false);
  };

  const handleToggleWatchlist = async () => {
    if (!selectedItem || !isAuthenticated) return;
    setSavingAction(true);
    setActionMessage(null);
    try {
      if (!inWatchlist) {
        await apiRequest(`/watchlist/${selectedItem.id}`, { method: 'POST' });
        setInWatchlist(true);
        setActionMessage('Adicionado à sua Watchlist!');
      } else {
        await apiRequest(`/watchlist/${selectedItem.id}`, { method: 'DELETE' });
        setInWatchlist(false);
        setActionMessage('Removido da sua Watchlist.');
      }
    } catch {
      setActionMessage('Não foi possível atualizar a Watchlist.');
    } finally {
      setSavingAction(false);
    }
  };

  const handleSaveWatchedRating = async (liked: boolean) => {
    if (!selectedItem || !isAuthenticated) return;
    setSavingAction(true);
    setActionMessage(null);
    setLikedState(liked);
    try {
      await apiRequest('/interactions', {
        method: 'POST',
        body: {
          contentId: selectedItem.id,
          status: 'WATCHED',
          liked,
          rating: ratingBuckets,
        },
      });
      setActionMessage(
        `Salvo como visto (${liked ? 'Gostei' : 'Não gostei'} · ${ratingBuckets} 🍿)!`,
      );
    } catch {
      setActionMessage('Não foi possível salvar sua avaliação.');
    } finally {
      setSavingAction(false);
    }
  };

  return (
    <div className="ctv-root">
      <style dangerouslySetInnerHTML={{ __html: TV_COMPAT_STYLES }} />

      {/* Top TV Navigation Bar */}
      <header className="ctv-header">
        <div className="ctv-brand-row">
          <div className="ctv-brand">
            <span className="ctv-brand-icon">
              <Tv size={22} aria-hidden="true" />
            </span>
            <div>
              <p className="ctv-brand-title">Claquet TV+</p>
              <p className="ctv-brand-sub">Smart TV Edition</p>
            </div>
          </div>

          <nav aria-label="Menu Smart TV" className="ctv-nav">
            <button
              type="button"
              onClick={() => setActiveTab('stream')}
              className={`ctv-btn ${activeTab === 'stream' ? 'ctv-btn-primary' : ''}`}
            >
              Catálogo
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('profile')}
              className={`ctv-btn ${activeTab === 'profile' ? 'ctv-btn-primary' : ''}`}
            >
              <User size={16} aria-hidden="true" />
              Perfil
            </button>
          </nav>
        </div>

        <div className="ctv-nav">
          {activeTab === 'stream' ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setAppliedQuery(searchInput.trim());
              }}
              className="ctv-search-form"
            >
              <input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Buscar filme ou série..."
                className="ctv-input"
              />
              <button type="submit" aria-label="Buscar" className="ctv-btn">
                <Search size={18} aria-hidden="true" />
              </button>
            </form>
          ) : null}

          {!authLoading && !isAuthenticated ? (
            <button
              type="button"
              onClick={() => {
                setPairModalOpen(true);
                void startTvPairing();
              }}
              className="ctv-btn ctv-btn-emerald"
            >
              <QrCode size={18} aria-hidden="true" />
              Entrar com QR Code
            </button>
          ) : user ? (
            <span className="ctv-btn" style={{ cursor: 'default' }}>
              {user.displayName || user.email}
            </span>
          ) : null}
        </div>
      </header>

      <main className="ctv-main">
        {activeTab === 'profile' ? (
          <section className="ctv-profile-box">
            <h1 style={{ margin: '0 0 12px 0', fontSize: 26, fontWeight: 800 }}>
              Sua Conta no Claquet TV+
            </h1>
            {isAuthenticated && user ? (
              <div>
                <p style={{ color: '#cbd5e1', fontSize: 15, lineHeight: 1.6, marginBottom: 20 }}>
                  Conectado como <strong style={{ color: '#fff' }}>{user.displayName || user.email}</strong>.
                  Suas avaliações em baldes de pipoca, Gostei/Não gostei e Watchlist ficam
                  sincronizados automaticamente entre a TV, o celular e o PC.
                </p>
                <div className="ctv-row">
                  <Link href="/watchlist" className="ctv-btn ctv-btn-primary">
                    <BookmarkCheck size={18} aria-hidden="true" />
                    Abrir Watchlist
                  </Link>
                  <Link href="/historico" className="ctv-btn">
                    <Film size={18} aria-hidden="true" />
                    Ver Histórico & Avaliações
                  </Link>
                </div>
              </div>
            ) : (
              <div>
                <p style={{ color: '#cbd5e1', fontSize: 15, marginBottom: 20 }}>
                  Faça login para sincronizar seu Continuar Assistindo, Watchlist e avaliações em
                  baldes de pipoca.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setPairModalOpen(true);
                    void startTvPairing();
                  }}
                  className="ctv-btn ctv-btn-primary"
                >
                  <QrCode size={18} aria-hidden="true" />
                  Entrar com QR Code / 6 dígitos
                </button>
              </div>
            )}
          </section>
        ) : (
          <>
            <div className="ctv-filters">
              <div className="ctv-row">
                {(
                  [
                    { id: 'ALL', label: 'Tudo' },
                    { id: 'MOVIE', label: 'Filmes' },
                    { id: 'SERIES', label: 'Séries' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setMediaType(opt.id)}
                    className={`ctv-btn ${mediaType === opt.id ? 'ctv-btn-active' : ''}`}
                  >
                    {opt.label}
                  </button>
                ))}
                {appliedQuery ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchInput('');
                      setAppliedQuery('');
                    }}
                    className="ctv-btn"
                  >
                    Limpar busca: &ldquo;{appliedQuery}&rdquo;
                  </button>
                ) : null}
              </div>

              <div className="ctv-streaming-row">
                <button
                  type="button"
                  onClick={() => setSelectedStreamingId(undefined)}
                  className={`ctv-btn ${!selectedStreamingId ? 'ctv-btn-primary' : ''}`}
                >
                  Todos os serviços
                </button>
                {TV_STREAMING_SERVICES.map((svc) => {
                  const active = selectedStreamingId === svc.catalogId;
                  return (
                    <button
                      key={svc.catalogId}
                      type="button"
                      onClick={() =>
                        setSelectedStreamingId((prev) =>
                          prev === svc.catalogId ? undefined : svc.catalogId,
                        )
                      }
                      className={`ctv-btn ${active ? 'ctv-btn-primary' : ''}`}
                    >
                      <img src={svc.logoUrl} alt={svc.name} className="ctv-svc-logo" />
                      <span>{svc.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {loading ? (
              <div style={{ padding: '48px 0', textAlign: 'center', color: '#94a3b8' }}>
                Carregando catálogo...
              </div>
            ) : shelves.length === 0 ? (
              <div
                style={{
                  padding: 36,
                  borderRadius: 16,
                  border: '1px solid rgba(255,255,255,0.12)',
                  background: 'rgba(255,255,255,0.04)',
                  textAlign: 'center',
                  color: '#cbd5e1',
                }}
              >
                Nenhum filme ou série encontrado para este filtro.
              </div>
            ) : (
              <div>
                {shelves.map((shelf) => (
                  <section key={shelf.id} className="ctv-shelf">
                    <h2 className="ctv-shelf-title">{shelf.title}</h2>
                    <div className="ctv-grid">
                      {shelf.items.map((item) => {
                        const poster = getPosterUrl(item.posterPath);
                        return (
                          <button
                            key={`${shelf.id}-${item.id}`}
                            type="button"
                            onClick={() => handleOpenItem(item)}
                            className="ctv-card"
                          >
                            <div className="ctv-poster-box">
                              {poster ? (
                                <img
                                  src={poster}
                                  alt={item.title}
                                  className="ctv-poster"
                                  loading="lazy"
                                />
                              ) : (
                                <div
                                  style={{
                                    height: '100%',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    color: '#64748b',
                                    fontSize: 13,
                                  }}
                                >
                                  Sem capa
                                </div>
                              )}
                            </div>
                            <div className="ctv-card-body">
                              <p className="ctv-card-title">{item.title}</p>
                              <p className="ctv-card-meta">
                                {item.type === 'SERIES' ? 'Série' : 'Filme'}
                                {item.releaseYear ? ` · ${item.releaseYear}` : ''}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                ))}
              </div>
            )}
          </>
        )}
      </main>

      {/* Modal de Login por QR Code / Código de 6 dígitos */}
      {pairModalOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Entrar na TV com QR Code"
          className="ctv-overlay"
          onClick={() => setPairModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="ctv-modal"
            style={{ maxWidth: 520, textAlign: 'center' }}
          >
            <div className="ctv-modal-head">
              <h2 style={{ margin: 0, fontSize: 22, fontWeight: 800 }}>Entrar na Smart TV</h2>
              <button
                type="button"
                onClick={() => setPairModalOpen(false)}
                aria-label="Fechar"
                className="ctv-btn"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            {pairStatus === 'loading' || pairStatus === 'signing_in' ? (
              <div style={{ padding: '32px 0' }}>
                <Loader2 size={32} aria-hidden="true" />
                <p style={{ color: '#cbd5e1', marginTop: 12 }}>
                  {pairStatus === 'signing_in'
                    ? 'Conectando sua conta na TV...'
                    : 'Gerando código de pareamento...'}
                </p>
              </div>
            ) : pairStatus === 'error' ? (
              <div style={{ padding: '16px 0' }}>
                <p style={{ color: '#fca5a5', marginBottom: 16 }}>{pairError}</p>
                <button
                  type="button"
                  onClick={() => void startTvPairing()}
                  className="ctv-btn ctv-btn-primary"
                >
                  <RefreshCw size={16} aria-hidden="true" />
                  Gerar novo código
                </button>
              </div>
            ) : pairCode && pairUrl ? (
              <div>
                <p style={{ color: '#cbd5e1', fontSize: 14, lineHeight: 1.5 }}>
                  Escaneie o QR Code com seu celular ou acesse{' '}
                  <strong style={{ color: '#fff' }}>cinematch-azure.vercel.app/tv/pair</strong> e
                  digite o código:
                </p>
                <div className="ctv-qr-box">
                  <img
                    src={`https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(pairUrl)}`}
                    alt="QR Code para login na Smart TV"
                    style={{ width: 176, height: 176, display: 'block' }}
                  />
                </div>
                <div className="ctv-code-box">
                  {pairCode.slice(0, 3)} {pairCode.slice(3)}
                </div>
                <div className="ctv-row" style={{ justifyContent: 'center', marginTop: 14 }}>
                  <button
                    type="button"
                    onClick={() => void startTvPairing()}
                    className="ctv-btn"
                  >
                    <RefreshCw size={15} aria-hidden="true" />
                    Novo código
                  </button>
                  <Link href="/login?redirect_url=/tv" className="ctv-btn">
                    <LogIn size={15} aria-hidden="true" />
                    Entrar com senha
                  </Link>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Modal de Ações Rápidas para Controle Remoto */}
      {selectedItem ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={selectedItem.title}
          className="ctv-overlay"
          onClick={() => setSelectedItem(null)}
        >
          <div onClick={(e) => e.stopPropagation()} className="ctv-modal">
            <div className="ctv-modal-head">
              <div>
                <p
                  style={{
                    margin: 0,
                    fontSize: 12,
                    fontWeight: 700,
                    textTransform: 'uppercase',
                    letterSpacing: '0.12em',
                    color: '#60a5fa',
                  }}
                >
                  {selectedItem.type === 'SERIES' ? 'Série' : 'Filme'}
                  {selectedItem.releaseYear ? ` · ${selectedItem.releaseYear}` : ''}
                </p>
                <h2 style={{ margin: '6px 0 0 0', fontSize: 26, fontWeight: 800 }}>
                  {selectedItem.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedItem(null)}
                aria-label="Fechar"
                className="ctv-btn"
              >
                <X size={20} aria-hidden="true" />
              </button>
            </div>

            {selectedItem.overview ? (
              <p style={{ color: '#cbd5e1', fontSize: 14, lineHeight: 1.55, marginBottom: 20 }}>
                {selectedItem.overview}
              </p>
            ) : null}

            <div className="ctv-row">
              <button
                type="button"
                autoFocus
                onClick={() => router.push(`/stream/${selectedItem.id}`)}
                className="ctv-btn ctv-btn-primary"
              >
                <Play size={18} aria-hidden="true" />
                Assistir agora
              </button>

              {isAuthenticated ? (
                <button
                  type="button"
                  disabled={savingAction}
                  onClick={() => void handleToggleWatchlist()}
                  className="ctv-btn"
                >
                  {inWatchlist ? (
                    <BookmarkCheck size={18} color="#34d399" aria-hidden="true" />
                  ) : (
                    <Bookmark size={18} aria-hidden="true" />
                  )}
                  {inWatchlist ? 'Na Watchlist' : 'Adicionar à Watchlist'}
                </button>
              ) : null}
            </div>

            {isAuthenticated ? (
              <div className="ctv-rating-box">
                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    marginBottom: 14,
                  }}
                >
                  <span
                    style={{
                      fontSize: 12,
                      fontWeight: 700,
                      textTransform: 'uppercase',
                      color: '#cbd5e1',
                    }}
                  >
                    Avaliar em Baldes de Pipoca
                  </span>
                  <div className="ctv-row">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setRatingBuckets(n)}
                        aria-label={`${n} baldes de pipoca`}
                        className="ctv-btn"
                        style={
                          n <= ratingBuckets
                            ? {
                                borderColor: '#fbbf24',
                                background: 'rgba(251,191,36,0.22)',
                                color: '#fcd34d',
                                padding: '8px 12px',
                              }
                            : { padding: '8px 12px' }
                        }
                      >
                        <Popcorn size={18} aria-hidden="true" />
                      </button>
                    ))}
                  </div>
                </div>

                <div className="ctv-row">
                  <button
                    type="button"
                    disabled={savingAction}
                    onClick={() => void handleSaveWatchedRating(true)}
                    className={`ctv-btn ${likedState === true ? 'ctv-btn-emerald' : ''}`}
                  >
                    <ThumbsUp size={16} aria-hidden="true" />
                    Visto · Gostei
                  </button>
                  <button
                    type="button"
                    disabled={savingAction}
                    onClick={() => void handleSaveWatchedRating(false)}
                    className="ctv-btn"
                    style={
                      likedState === false
                        ? { borderColor: '#f87171', background: 'rgba(239,68,68,0.25)', color: '#fecaca' }
                        : undefined
                    }
                  >
                    <ThumbsDown size={16} aria-hidden="true" />
                    Visto · Não gostei
                  </button>
                </div>

                {actionMessage ? (
                  <p
                    style={{
                      marginTop: 12,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      fontSize: 13,
                      fontWeight: 700,
                      color: '#6ee7b7',
                    }}
                  >
                    <Check size={16} aria-hidden="true" />
                    {actionMessage}
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
